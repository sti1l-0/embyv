//! Emby REST API client, session persistence, and playback lifecycle manager (`src-tauri/src/emby/`).
//! Phase 2 Track A owner: `architect` (`rust-emby`).

pub mod client;
pub mod commands;
pub mod models;
pub mod segments;
pub mod trickplay;
pub mod wire;

#[cfg(test)]
mod tests;

use std::{collections::HashMap, fs, path::PathBuf, sync::Arc, time::Duration};

use reqwest::Method;
use serde_json::json;
use tokio::{sync::RwLock, task::JoinSet};
use uuid::Uuid;

use crate::{
    config::models::{NetworkProxyMode, NetworkSettings},
    error::{AppError, AppResult},
};

pub use models::{
    map_emby_audio_to_mpv_aid, map_emby_sub_to_mpv_sid, seconds_to_ticks, ticks_to_seconds,
};

use client::{
    build_auth_headers, build_http_client_with_network, build_mpv_device_profile_body,
    build_resolved_playback_source, detect_device_name, format_emby_sort_by, format_now_iso8601,
    map_http_status_error, map_reqwest_error, normalize_candidate_base_url,
    probe_and_resolve_server_url, send_emby_empty, send_emby_json, DEFAULT_MAX_STREAMING_BITRATE,
    LATEST_ITEM_FIELDS, RESUME_ITEM_FIELDS, STANDARD_ITEM_FIELDS,
};
use models::{
    EmbyChapter, EmbyFilterTag, EmbyItem, EmbyItemsQuery, EmbyItemsResult, EmbyLibraryView,
    EmbyLoginRequest, EmbyPosterPreview, EmbySearchQuery, EmbyServerAccount, EmbyUserData,
    MediaSegmentsResult, PlaybackInfoRequest, PlaybackProgressPayload, PlaybackStoppedPayload,
    PublicServerInfo, ResolvedPlaybackSource, ServersSnapshot, TrickplayPreviewKind,
    TrickplayPreviewResult,
};
use trickplay::{
    compute_trickplay_sprite, extract_bif_jpeg_frame, match_chapter_at_seconds,
    select_best_trickplay_bucket, RawTrickplayInfo, ROKU_BIF_MAGIC,
};
use wire::{
    RawAuthResponse, RawEmbyItem, RawItemsEnvelope, RawPlaybackInfoResponse, RawUserData,
};

#[derive(Debug, Clone)]
struct CachedTrickplayMeta {
    default_media_source_id: Option<String>,
    trickplay: HashMap<String, HashMap<String, RawTrickplayInfo>>,
    chapters: Vec<EmbyChapter>,
}

pub struct EmbyState {
    pub servers_file: PathBuf,
    device_name: String,
    default_device_id: String,
    snapshot: RwLock<ServersSnapshot>,
    network_cache: RwLock<NetworkSettings>,
    /// Tracks `play_session_id -> delivery_method` so `report_stopped` cleans up HLS transcodes.
    active_sessions: RwLock<HashMap<String, String>>,
    /// In-memory cache `(server_id, item_id) -> Trickplay & Chapters metadata` for zero-latency scrubbing.
    trickplay_meta_cache: RwLock<HashMap<(String, String), CachedTrickplayMeta>>,
    /// Bounded in-memory cache `(server_id, item_id, media_source_id) -> Option<Arc<Vec<u8>>>` for Roku `.bif`.
    bif_cache: RwLock<HashMap<(String, String, String), Option<Arc<Vec<u8>>>>>,
    /// In-memory cache `(server_id, series_id) -> ProviderIds` so binge-watching avoids repeated series fetches.
    series_provider_cache: RwLock<HashMap<(String, String), HashMap<String, String>>>,
    /// In-memory cache `(server_id, item_id, use_online_db) -> MediaSegmentsResult`.
    media_segments_cache: RwLock<HashMap<(String, String, bool), MediaSegmentsResult>>,
}

impl EmbyState {
    pub fn init(servers_file: PathBuf) -> AppResult<Self> {
        if let Some(parent) = servers_file.parent() {
            fs::create_dir_all(parent)?;
        }

        let initial = if servers_file.exists() {
            match fs::read_to_string(&servers_file) {
                Ok(raw) => serde_json::from_str::<ServersSnapshot>(&raw).unwrap_or_default(),
                Err(_) => ServersSnapshot::default(),
            }
        } else {
            ServersSnapshot::default()
        };

        let default_device_id = initial
            .servers
            .first()
            .map(|s| s.device_id.clone())
            .filter(|id| !id.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let default_network = NetworkSettings {
            ignore_ssl: true,
            proxy_mode: NetworkProxyMode::System,
            proxy_address: "DIRECT".to_string(),
        };

        Ok(Self {
            servers_file,
            device_name: detect_device_name(),
            default_device_id,
            snapshot: RwLock::new(initial),
            network_cache: RwLock::new(default_network),
            active_sessions: RwLock::new(HashMap::new()),
            trickplay_meta_cache: RwLock::new(HashMap::new()),
            bif_cache: RwLock::new(HashMap::new()),
            series_provider_cache: RwLock::new(HashMap::new()),
            media_segments_cache: RwLock::new(HashMap::new()),
        })
    }

    /// Builds a `reqwest::Client` honoring `ignore_ssl` for self-signed NAS certificates.
    pub fn build_http_client(ignore_ssl: bool) -> AppResult<reqwest::Client> {
        let client = reqwest::Client::builder()
            .danger_accept_invalid_certs(ignore_ssl)
            .gzip(true)
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .build()?;
        Ok(client)
    }

    /// Updates the cached `NetworkSettings` (ignoreSsl + proxy) from `ConfigState` and builds an HTTP client.
    pub async fn client_for_network(&self, network: &NetworkSettings) -> AppResult<reqwest::Client> {
        {
            let mut guard = self.network_cache.write().await;
            *guard = network.clone();
        }
        build_http_client_with_network(network)
    }

    async fn client_with_ignore_ssl(&self, ignore_ssl: bool) -> AppResult<reqwest::Client> {
        let mut net = self.network_cache.read().await.clone();
        net.ignore_ssl = ignore_ssl;
        build_http_client_with_network(&net)
    }

    pub async fn get_snapshot(&self) -> ServersSnapshot {
        self.snapshot.read().await.clone()
    }

    /// Atomically persists `servers.json` via temporary sibling file + rename.
    pub async fn save_snapshot(&self, next: ServersSnapshot) -> AppResult<ServersSnapshot> {
        if let Some(parent) = self.servers_file.parent() {
            fs::create_dir_all(parent)?;
        }
        let raw = serde_json::to_string_pretty(&next)?;
        let tmp_path = self.servers_file.with_extension("json.tmp");
        fs::write(&tmp_path, &raw)?;
        if let Err(_rename_err) = fs::rename(&tmp_path, &self.servers_file) {
            // Fallback overwrite on Windows if antivirus briefly holds handle
            fs::write(&self.servers_file, &raw)?;
            let _ = fs::remove_file(&tmp_path);
        }

        let mut guard = self.snapshot.write().await;
        *guard = next.clone();
        Ok(next)
    }

    pub async fn get_active_server(&self) -> Option<EmbyServerAccount> {
        let snap = self.snapshot.read().await;
        if let Some(active_id) = &snap.active_server_id {
            if let Some(found) = snap.servers.iter().find(|s| &s.id == active_id) {
                return Some(found.clone());
            }
        }
        snap.servers.first().cloned()
    }

    pub async fn require_active_server(&self) -> AppResult<EmbyServerAccount> {
        self.get_active_server()
            .await
            .ok_or_else(|| AppError::AuthRequired("尚未连接 Emby 服务器，请先添加并登录".to_string()))
    }

    pub async fn touch_last_watched(&self, server_id: &str) -> AppResult<()> {
        let mut snap = self.get_snapshot().await;
        let now = format_now_iso8601();
        let mut changed = false;
        for srv in &mut snap.servers {
            if srv.id == server_id {
                srv.last_watched_at = Some(now.clone());
                srv.online = true;
                changed = true;
                break;
            }
        }
        if changed {
            self.save_snapshot(snap).await?;
        }
        Ok(())
    }

    // =========================================================================
    // 1. Server Connectivity, Login & Account Switching
    // =========================================================================

    pub async fn ping_server(
        &self,
        server_url: &str,
        network: &NetworkSettings,
        ignore_ssl_override: Option<bool>,
    ) -> AppResult<PublicServerInfo> {
        let mut effective_net = network.clone();
        if let Some(ov) = ignore_ssl_override {
            effective_net.ignore_ssl = ov;
        }
        let client = self.client_for_network(&effective_net).await?;
        let normalized = normalize_candidate_base_url(server_url, None, None, None)?;
        let (_locked_url, info) = probe_and_resolve_server_url(
            &client,
            &normalized,
            &self.device_name,
            &self.default_device_id,
        )
        .await?;
        Ok(info)
    }

    pub async fn login(
        &self,
        req: EmbyLoginRequest,
        network: &NetworkSettings,
    ) -> AppResult<EmbyServerAccount> {
        let username = req.username.trim();
        if username.is_empty() {
            return Err(AppError::InvalidInput("用户名不能为空".to_string()));
        }

        let mut effective_net = network.clone();
        if let Some(ov) = req.ignore_ssl {
            effective_net.ignore_ssl = ov;
        }
        let client = self.client_for_network(&effective_net).await?;

        let candidate_base = normalize_candidate_base_url(
            &req.host,
            req.port,
            req.base_path.as_deref(),
            req.use_https,
        )?;

        // Probe `/emby/System/Info/Public` then `/System/Info/Public` to lock `serverUrl`
        let (locked_server_url, public_info) = probe_and_resolve_server_url(
            &client,
            &candidate_base,
            &self.device_name,
            &self.default_device_id,
        )
        .await?;

        // Reuse existing account ID & deviceId when re-authenticating same server + username
        let existing_snap = self.get_snapshot().await;
        let existing_entry = existing_snap.servers.iter().find(|s| {
            (s.server_url.eq_ignore_ascii_case(&locked_server_url)
                || (!public_info.id.is_empty() && s.server_system_id == public_info.id))
                && s.username.eq_ignore_ascii_case(username)
        });

        let device_id = existing_entry
            .map(|s| s.device_id.clone())
            .filter(|d| !d.trim().is_empty())
            .unwrap_or_else(|| self.default_device_id.clone());

        let auth_headers = build_auth_headers(None, None, &self.device_name, &device_id)?;
        let auth_url = format!("{locked_server_url}/Users/AuthenticateByName");
        let auth_body = json!({
            "Username": username,
            "Pw": req.password.unwrap_or_default(),
        });

        let resp = client
            .post(&auth_url)
            .headers(auth_headers)
            .json(&auth_body)
            .send()
            .await
            .map_err(map_reqwest_error)?;

        let status = resp.status();
        let bytes = resp.bytes().await.map_err(map_reqwest_error)?;
        if !status.is_success() {
            let snippet = String::from_utf8_lossy(&bytes);
            return Err(map_http_status_error(status, &snippet));
        }

        let raw_auth: RawAuthResponse = serde_json::from_slice(&bytes).map_err(|e| {
            AppError::EmbyApi(format!("解析登录响应失败: {e}"))
        })?;

        if raw_auth.access_token.trim().is_empty() || raw_auth.user.id.trim().is_empty() {
            return Err(AppError::EmbyApi(
                "登录响应缺少 AccessToken 或 UserId".to_string(),
            ));
        }

        let now = format_now_iso8601();
        let display_name = req
            .display_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| public_info.server_name.clone());

        let server_system_id = if !public_info.id.is_empty() {
            public_info.id
        } else {
            raw_auth
                .server_id
                .or(raw_auth.user.server_id)
                .unwrap_or_else(|| Uuid::new_v4().simple().to_string())
        };

        let account = EmbyServerAccount {
            id: existing_entry
                .map(|s| s.id.clone())
                .unwrap_or_else(|| Uuid::new_v4().to_string()),
            server_system_id,
            protocol: req.protocol,
            display_name,
            server_url: locked_server_url,
            username: if raw_auth.user.name.trim().is_empty() {
                username.to_string()
            } else {
                raw_auth.user.name
            },
            user_id: raw_auth.user.id,
            access_token: raw_auth.access_token,
            device_id,
            primary_image_tag: raw_auth.user.primary_image_tag,
            last_connected_at: Some(now),
            last_watched_at: existing_entry.and_then(|s| s.last_watched_at.clone()),
            is_private: existing_entry.map(|s| s.is_private).unwrap_or(false),
            online: true,
        };

        let mut next_snap = existing_snap;
        if let Some(slot) = next_snap.servers.iter_mut().find(|s| s.id == account.id) {
            *slot = account.clone();
        } else {
            next_snap.servers.push(account.clone());
        }
        next_snap.active_server_id = Some(account.id.clone());
        self.save_snapshot(next_snap).await?;

        Ok(account)
    }

    // =========================================================================
    // 2. Browse, Search & Detail Operations
    // =========================================================================

    pub async fn get_views(&self, network: &NetworkSettings) -> AppResult<Vec<EmbyLibraryView>> {
        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/Views", server.user_id);
        let envelope: RawItemsEnvelope<RawEmbyItem> = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &[],
            None,
        )
        .await?;

        // Concurrently fetch up to 4 poster previews per library view for the 2x2 Home collage (`01_home.png`)
        let raw_views = envelope.items;
        let mut join_set = JoinSet::new();

        for (idx, view_raw) in raw_views.iter().enumerate() {
            let view_id = view_raw.id.clone();
            let col_type = view_raw
                .collection_type
                .as_deref()
                .unwrap_or("")
                .to_lowercase();
            let include_types = match col_type.as_str() {
                "movies" => "Movie",
                "tvshows" => "Series",
                "boxsets" => "BoxSet",
                _ => "Movie,Series,BoxSet,Video",
            }
            .to_string();

            let client_cl = client.clone();
            let server_cl = server.clone();
            let dev_name = self.device_name.clone();

            join_set.spawn(async move {
                let items_path = format!("Users/{}/Items", server_cl.user_id);
                let query = vec![
                    ("ParentId", view_id),
                    ("Recursive", "true".to_string()),
                    ("IncludeItemTypes", include_types),
                    ("SortBy", "DateCreated,SortName".to_string()),
                    ("SortOrder", "Descending".to_string()),
                    ("Limit", "4".to_string()),
                    ("EnableImageTypes", "Primary".to_string()),
                    ("ImageTypeLimit", "1".to_string()),
                ];

                let previews = match send_emby_json::<RawItemsEnvelope<RawEmbyItem>>(
                    &client_cl,
                    &server_cl,
                    &dev_name,
                    Method::GET,
                    &items_path,
                    &query,
                    None,
                )
                .await
                {
                    Ok(env) => env
                        .items
                        .into_iter()
                        .filter_map(|it| {
                            it.image_tags.primary.map(|tag| EmbyPosterPreview {
                                item_id: it.id,
                                image_tag: tag,
                            })
                        })
                        .take(4)
                        .collect(),
                    Err(_) => Vec::new(),
                };

                (idx, previews)
            });
        }

        let mut previews_by_idx: HashMap<usize, Vec<EmbyPosterPreview>> = HashMap::new();
        while let Some(joined) = join_set.join_next().await {
            if let Ok((idx, list)) = joined {
                previews_by_idx.insert(idx, list);
            }
        }

        let views = raw_views
            .into_iter()
            .enumerate()
            .map(|(idx, raw)| {
                let previews = previews_by_idx.remove(&idx).unwrap_or_default();
                raw.into_library_view(&server.server_system_id, previews)
            })
            .collect();

        Ok(views)
    }

    pub async fn get_resume_items(
        &self,
        network: &NetworkSettings,
        limit: Option<u32>,
        parent_id: Option<String>,
    ) -> AppResult<Vec<EmbyItem>> {
        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/Items/Resume", server.user_id);
        let mut query = vec![
            ("Limit", limit.unwrap_or(20).to_string()),
            ("Recursive", "true".to_string()),
            ("MediaTypes", "Video".to_string()),
            ("EnableImageTypes", "Primary,Backdrop,Thumb,Logo".to_string()),
            ("ImageTypeLimit", "1".to_string()),
            ("Fields", RESUME_ITEM_FIELDS.to_string()),
        ];
        if let Some(pid) = parent_id.filter(|s| !s.trim().is_empty()) {
            query.push(("ParentId", pid));
        }

        let env: RawItemsEnvelope<RawEmbyItem> = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &query,
            None,
        )
        .await?;

        Ok(env
            .items
            .into_iter()
            .map(|it| it.into_item(&server.server_system_id))
            .collect())
    }

    pub async fn get_latest_items(
        &self,
        network: &NetworkSettings,
        parent_id: Option<String>,
        include_item_types: Option<String>,
        limit: Option<u32>,
    ) -> AppResult<Vec<EmbyItem>> {
        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/Items/Latest", server.user_id);
        let mut query = vec![
            ("Limit", limit.unwrap_or(20).to_string()),
            ("EnableImageTypes", "Primary,Backdrop,Thumb,Logo".to_string()),
            ("ImageTypeLimit", "1".to_string()),
            ("Fields", LATEST_ITEM_FIELDS.to_string()),
        ];
        if let Some(pid) = parent_id.filter(|s| !s.trim().is_empty()) {
            query.push(("ParentId", pid));
        }
        if let Some(types) = include_item_types.filter(|s| !s.trim().is_empty()) {
            query.push(("IncludeItemTypes", types));
        }

        // `/Items/Latest` returns a top-level JSON array `[ {...} ]`; accept envelope fallback too.
        let value: serde_json::Value = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &query,
            None,
        )
        .await?;

        let raw_items: Vec<RawEmbyItem> = if value.is_array() {
            serde_json::from_value(value)?
        } else {
            let env: RawItemsEnvelope<RawEmbyItem> = serde_json::from_value(value)?;
            env.items
        };

        Ok(raw_items
            .into_iter()
            .map(|it| it.into_item(&server.server_system_id))
            .collect())
    }

    pub async fn get_items(
        &self,
        network: &NetworkSettings,
        q: EmbyItemsQuery,
    ) -> AppResult<EmbyItemsResult> {
        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/Items", server.user_id);
        let start_index = q.start_index.unwrap_or(0);
        let limit = q.limit.unwrap_or(60);
        let recursive = q.recursive.unwrap_or(true);
        let sort_by = format_emby_sort_by(q.sort_by.as_deref());
        let sort_order = q
            .sort_order
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Descending")
            .to_string();

        let mut query: Vec<(&str, String)> = vec![
            ("Recursive", recursive.to_string()),
            ("StartIndex", start_index.to_string()),
            ("Limit", limit.to_string()),
            ("SortBy", sort_by),
            ("SortOrder", sort_order),
            ("EnableImageTypes", "Primary,Backdrop,Thumb,Logo".to_string()),
            ("ImageTypeLimit", "1".to_string()),
            ("Fields", STANDARD_ITEM_FIELDS.to_string()),
        ];

        if let Some(pid) = q.parent_id.filter(|s| !s.trim().is_empty()) {
            query.push(("ParentId", pid));
        }
        if let Some(types) = q.include_item_types.filter(|v| !v.is_empty()) {
            query.push(("IncludeItemTypes", types.join(",")));
        }
        if let Some(term) = q.search_term.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            query.push(("SearchTerm", term));
        }
        if let Some(fav) = q.is_favorite {
            query.push(("IsFavorite", fav.to_string()));
        }
        if let Some(played) = q.is_played {
            query.push(("IsPlayed", played.to_string()));
        }
        if q.is_resumable == Some(true) {
            query.push(("Filters", "IsResumable".to_string()));
        }
        if let Some(genres) = q.genres.filter(|v| !v.is_empty()) {
            query.push(("Genres", genres.join("|")));
        }
        if let Some(tags) = q.tags.filter(|v| !v.is_empty()) {
            query.push(("Tags", tags.join("|")));
        }
        if let Some(years) = q.years.filter(|v| !v.is_empty()) {
            let joined = years
                .into_iter()
                .map(|y| y.to_string())
                .collect::<Vec<_>>()
                .join(",");
            query.push(("Years", joined));
        }
        if let Some(studios) = q.studios.filter(|v| !v.is_empty()) {
            query.push(("Studios", studios.join("|")));
        }
        if let Some(ratings) = q.official_ratings.filter(|v| !v.is_empty()) {
            query.push(("OfficialRatings", ratings.join("|")));
        }
        if let Some(person_ids) = q.person_ids.filter(|v| !v.is_empty()) {
            query.push(("PersonIds", person_ids.join(",")));
        }

        let env: RawItemsEnvelope<RawEmbyItem> = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &query,
            None,
        )
        .await?;

        let items: Vec<EmbyItem> = env
            .items
            .into_iter()
            .map(|it| it.into_item(&server.server_system_id))
            .collect();
        let total = env.total_record_count.unwrap_or(items.len() as u32);

        Ok(EmbyItemsResult {
            items,
            total_record_count: total,
            start_index: env.start_index.unwrap_or(start_index),
        })
    }

    pub async fn search(
        &self,
        network: &NetworkSettings,
        q: EmbySearchQuery,
    ) -> AppResult<EmbyItemsResult> {
        let trimmed = q.keyword.trim().to_string();
        if trimmed.is_empty() {
            return Ok(EmbyItemsResult {
                items: Vec::new(),
                total_record_count: 0,
                start_index: 0,
            });
        }

        let include_types = q.include_item_types.filter(|v| !v.is_empty()).or_else(|| {
            Some(vec![
                "Movie".to_string(),
                "Series".to_string(),
                "Episode".to_string(),
                "BoxSet".to_string(),
                "Person".to_string(),
            ])
        });

        self.get_items(
            network,
            EmbyItemsQuery {
                parent_id: q.parent_id,
                include_item_types: include_types,
                sort_by: Some("SortName".to_string()),
                sort_order: Some("Ascending".to_string()),
                start_index: Some(0),
                limit: Some(q.limit.unwrap_or(48)),
                recursive: Some(true),
                search_term: Some(trimmed),
                ..Default::default()
            },
        )
        .await
    }

    pub async fn get_genres(
        &self,
        network: &NetworkSettings,
        parent_id: Option<String>,
        include_item_types: Option<String>,
    ) -> AppResult<Vec<EmbyFilterTag>> {
        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let mut query = vec![
            ("UserId", server.user_id.clone()),
            ("Recursive", "true".to_string()),
            ("SortBy", "SortName".to_string()),
            ("SortOrder", "Ascending".to_string()),
            ("Fields", "ItemCounts,ChildCount".to_string()),
        ];
        if let Some(pid) = parent_id.filter(|s| !s.trim().is_empty()) {
            query.push(("ParentId", pid));
        }
        if let Some(types) = include_item_types.filter(|s| !s.trim().is_empty()) {
            query.push(("IncludeItemTypes", types));
        }

        let env: RawItemsEnvelope<RawEmbyItem> = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            "Genres",
            &query,
            None,
        )
        .await?;

        Ok(env.items.into_iter().map(|g| g.into_filter_tag()).collect())
    }

    pub async fn get_item_detail(
        &self,
        network: &NetworkSettings,
        item_id: &str,
    ) -> AppResult<EmbyItem> {
        let clean_id = item_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("条目 ID 不能为空".to_string()));
        }

        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/Items/{}", server.user_id, clean_id);
        let raw: RawEmbyItem = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &[],
            None,
        )
        .await?;

        Ok(raw.into_item(&server.server_system_id))
    }

    pub async fn get_seasons(
        &self,
        network: &NetworkSettings,
        series_id: &str,
    ) -> AppResult<Vec<EmbyItem>> {
        let clean_id = series_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("剧集 ID 不能为空".to_string()));
        }

        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Shows/{clean_id}/Seasons");
        let query = vec![
            ("UserId", server.user_id.clone()),
            (
                "Fields",
                "BasicSyncInfo,Overview,PrimaryImageAspectRatio,ChildCount,RecursiveItemCount,UserData"
                    .to_string(),
            ),
            ("EnableImageTypes", "Primary,Backdrop,Thumb,Logo".to_string()),
        ];

        let env: RawItemsEnvelope<RawEmbyItem> = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &query,
            None,
        )
        .await?;

        Ok(env
            .items
            .into_iter()
            .map(|it| it.into_item(&server.server_system_id))
            .collect())
    }

    pub async fn get_episodes(
        &self,
        network: &NetworkSettings,
        series_id: &str,
        season_id: Option<String>,
    ) -> AppResult<Vec<EmbyItem>> {
        let clean_id = series_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("剧集 ID 不能为空".to_string()));
        }

        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Shows/{clean_id}/Episodes");
        let mut query = vec![
            ("UserId", server.user_id.clone()),
            (
                "Fields",
                "Overview,MediaSources,MediaStreams,Chapters,PrimaryImageAspectRatio,UserData,ParentId"
                    .to_string(),
            ),
            ("EnableImageTypes", "Primary,Backdrop,Thumb,Logo".to_string()),
        ];
        if let Some(sid) = season_id.filter(|s| !s.trim().is_empty()) {
            query.push(("SeasonId", sid));
        }

        let env: RawItemsEnvelope<RawEmbyItem> = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &query,
            None,
        )
        .await?;

        Ok(env
            .items
            .into_iter()
            .map(|it| it.into_item(&server.server_system_id))
            .collect())
    }

    pub async fn toggle_favorite(
        &self,
        network: &NetworkSettings,
        item_id: &str,
        favorite: bool,
    ) -> AppResult<EmbyUserData> {
        let clean_id = item_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("条目 ID 不能为空".to_string()));
        }

        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/FavoriteItems/{clean_id}", server.user_id);
        let method = if favorite {
            Method::POST
        } else {
            Method::DELETE
        };

        let raw: RawUserData = send_emby_json(
            &client,
            &server,
            &self.device_name,
            method,
            &path,
            &[],
            None,
        )
        .await?;

        Ok(raw.into())
    }

    pub async fn toggle_played(
        &self,
        network: &NetworkSettings,
        item_id: &str,
        played: bool,
    ) -> AppResult<EmbyUserData> {
        let clean_id = item_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("条目 ID 不能为空".to_string()));
        }

        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;

        let path = format!("Users/{}/PlayedItems/{clean_id}", server.user_id);
        let method = if played {
            Method::POST
        } else {
            Method::DELETE
        };

        let raw: RawUserData = send_emby_json(
            &client,
            &server,
            &self.device_name,
            method,
            &path,
            &[],
            None,
        )
        .await?;

        Ok(raw.into())
    }

    pub async fn get_person_items(
        &self,
        network: &NetworkSettings,
        person_id: &str,
        include_item_types: Option<Vec<String>>,
        limit: Option<u32>,
    ) -> AppResult<EmbyItemsResult> {
        let clean_id = person_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("演职人员 ID 不能为空".to_string()));
        }

        let types = include_item_types.filter(|v| !v.is_empty()).or_else(|| {
            Some(vec!["Movie".to_string(), "Series".to_string()])
        });

        self.get_items(
            network,
            EmbyItemsQuery {
                include_item_types: types,
                sort_by: Some("ProductionYear".to_string()),
                sort_order: Some("Descending".to_string()),
                start_index: Some(0),
                limit: Some(limit.unwrap_or(60)),
                recursive: Some(true),
                person_ids: Some(vec![clean_id.to_string()]),
                ..Default::default()
            },
        )
        .await
    }

    pub async fn get_collections(
        &self,
        network: &NetworkSettings,
        parent_id: Option<String>,
        sort_by: Option<String>,
        sort_order: Option<String>,
        start_index: Option<u32>,
        limit: Option<u32>,
        is_favorite: Option<bool>,
    ) -> AppResult<EmbyItemsResult> {
        self.get_items(
            network,
            EmbyItemsQuery {
                parent_id,
                include_item_types: Some(vec!["BoxSet".to_string()]),
                sort_by: sort_by.or_else(|| Some("SortName".to_string())),
                sort_order: sort_order.or_else(|| Some("Ascending".to_string())),
                start_index,
                limit: Some(limit.unwrap_or(60)),
                recursive: Some(true),
                is_favorite,
                ..Default::default()
            },
        )
        .await
    }

    pub async fn get_collection_items(
        &self,
        network: &NetworkSettings,
        collection_id: &str,
        sort_by: Option<String>,
        sort_order: Option<String>,
    ) -> AppResult<EmbyItemsResult> {
        let clean_id = collection_id.trim();
        if clean_id.is_empty() {
            return Err(AppError::InvalidInput("合集 ID 不能为空".to_string()));
        }

        self.get_items(
            network,
            EmbyItemsQuery {
                parent_id: Some(clean_id.to_string()),
                sort_by: sort_by.or_else(|| Some("ProductionYear".to_string())),
                sort_order: sort_order.or_else(|| Some("Ascending".to_string())),
                start_index: Some(0),
                limit: Some(200),
                recursive: Some(false),
                ..Default::default()
            },
        )
        .await
    }

    /// Resolves scrubber thumbnail preview via:
    /// 1) Emby 4.8+ Trickplay Tile Sprites (`/Videos/{id}/Trickplay/{width}/{tile}.jpg`)
    /// 2) Roku `.bif` Binary Index Frame (`/Videos/{id}/index.bif` -> `data:image/jpeg;base64,...`)
    /// 3) Item Chapter Image / Chapter Name fallback (`/Items/{id}/Images/Chapter/{idx}`)
    pub async fn get_trickplay_preview(
        &self,
        network: &NetworkSettings,
        item_id: &str,
        media_source_id: Option<String>,
        seconds: f64,
        width: Option<u32>,
    ) -> AppResult<TrickplayPreviewResult> {
        use base64::Engine as _;

        let clean_id = item_id.trim();
        if clean_id.is_empty() {
            return Ok(TrickplayPreviewResult {
                kind: TrickplayPreviewKind::None,
                image_url: None,
                data_uri: None,
                sprite_x: None,
                sprite_y: None,
                sprite_width: None,
                sprite_height: None,
                chapter_name: None,
            });
        }

        let server = self.require_active_server().await?;
        let client = self.client_for_network(network).await?;
        let preferred_w = width.unwrap_or(320).max(120);

        // 1. Load or fetch cached item Trickplay + Chapters metadata
        let meta_key = (server.id.clone(), clean_id.to_string());
        let meta = if let Some(cached) = self.trickplay_meta_cache.read().await.get(&meta_key).cloned() {
            cached
        } else {
            let path = format!("Users/{}/Items/{clean_id}", server.user_id);
            let query = [("Fields", "Trickplay,Chapters,MediaSources".to_string())];
            let fetched = match send_emby_json::<RawEmbyItem>(
                &client,
                &server,
                &self.device_name,
                Method::GET,
                &path,
                &query,
                None,
            )
            .await
            {
                Ok(raw) => CachedTrickplayMeta {
                    default_media_source_id: raw.media_sources.first().map(|ms| ms.id.clone()),
                    trickplay: raw.trickplay,
                    chapters: raw.chapters.into_iter().map(Into::into).collect(),
                },
                Err(_) => CachedTrickplayMeta {
                    default_media_source_id: None,
                    trickplay: HashMap::new(),
                    chapters: Vec::new(),
                },
            };
            let mut guard = self.trickplay_meta_cache.write().await;
            if guard.len() >= 32 {
                guard.clear();
            }
            guard.insert(meta_key, fetched.clone());
            fetched
        };

        let matched_chapter = match_chapter_at_seconds(&meta.chapters, seconds);
        let chapter_name = matched_chapter
            .map(|(_, ch)| ch.name.clone())
            .filter(|n| !n.trim().is_empty());

        let effective_ms_id = media_source_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .or_else(|| meta.default_media_source_id.clone())
            .unwrap_or_else(|| clean_id.to_string());

        let base = server.server_url.trim_end_matches('/');

        // Strategy 1: Emby 4.8+ Trickplay Tile Sprites
        if !meta.trickplay.is_empty() {
            let bucket_map = meta
                .trickplay
                .get(&effective_ms_id)
                .or_else(|| meta.trickplay.values().next());

            if let Some(buckets) = bucket_map {
                if let Some((width_key, info)) = select_best_trickplay_bucket(buckets, preferred_w) {
                    if let Some(coords) = compute_trickplay_sprite(info, seconds) {
                        let mut url = url::Url::parse(&format!(
                            "{base}/Videos/{clean_id}/Trickplay/{width_key}/{}.jpg",
                            coords.tile_index
                        ))
                        .map_err(|e| AppError::EmbyApi(format!("构造 Trickplay URL 失败: {e}")))?;
                        url.query_pairs_mut()
                            .append_pair("MediaSourceId", &effective_ms_id)
                            .append_pair("api_key", &server.access_token);

                        return Ok(TrickplayPreviewResult {
                            kind: TrickplayPreviewKind::Sprite,
                            image_url: Some(url.to_string()),
                            data_uri: None,
                            sprite_x: Some(coords.sprite_x),
                            sprite_y: Some(coords.sprite_y),
                            sprite_width: Some(coords.width),
                            sprite_height: Some(coords.height),
                            chapter_name,
                        });
                    }
                }
            }
        }

        // Strategy 2: Roku `.bif` Binary Index Frame
        let bif_key = (server.id.clone(), clean_id.to_string(), effective_ms_id.clone());
        let cached_bif_opt = self.bif_cache.read().await.get(&bif_key).cloned();
        let bif_bytes_opt = match cached_bif_opt {
            Some(existing) => existing,
            None => {
                let fetched_bif = self
                    .probe_and_download_bif(&client, &server, clean_id, &effective_ms_id, preferred_w)
                    .await;
                let mut guard = self.bif_cache.write().await;
                if guard.len() >= 6 {
                    guard.clear();
                }
                guard.insert(bif_key, fetched_bif.clone());
                fetched_bif
            }
        };

        if let Some(bif_arc) = bif_bytes_opt {
            if let Some(jpeg_slice) = extract_bif_jpeg_frame(&bif_arc, seconds) {
                let encoded = base64::engine::general_purpose::STANDARD.encode(jpeg_slice);
                return Ok(TrickplayPreviewResult {
                    kind: TrickplayPreviewKind::Image,
                    image_url: None,
                    data_uri: Some(format!("data:image/jpeg;base64,{encoded}")),
                    sprite_x: None,
                    sprite_y: None,
                    sprite_width: None,
                    sprite_height: None,
                    chapter_name,
                });
            }
        }

        // Strategy 3: Chapter Thumbnail Image / Chapter Name Fallback
        if let Some((ch_idx, ch)) = matched_chapter {
            if let Some(tag) = ch.image_tag.as_deref().filter(|t| !t.trim().is_empty()) {
                let mut ch_url = url::Url::parse(&format!(
                    "{base}/Items/{clean_id}/Images/Chapter/{ch_idx}"
                ))
                .map_err(|e| AppError::EmbyApi(format!("构造章节预览 URL 失败: {e}")))?;
                ch_url
                    .query_pairs_mut()
                    .append_pair("maxWidth", &preferred_w.to_string())
                    .append_pair("tag", tag)
                    .append_pair("api_key", &server.access_token);

                return Ok(TrickplayPreviewResult {
                    kind: TrickplayPreviewKind::Image,
                    image_url: Some(ch_url.to_string()),
                    data_uri: None,
                    sprite_x: None,
                    sprite_y: None,
                    sprite_width: None,
                    sprite_height: None,
                    chapter_name,
                });
            }
        }

        Ok(TrickplayPreviewResult {
            kind: TrickplayPreviewKind::None,
            image_url: None,
            data_uri: None,
            sprite_x: None,
            sprite_y: None,
            sprite_width: None,
            sprite_height: None,
            chapter_name,
        })
    }

    async fn probe_and_download_bif(
        &self,
        client: &reqwest::Client,
        server: &EmbyServerAccount,
        item_id: &str,
        media_source_id: &str,
        preferred_w: u32,
    ) -> Option<Arc<Vec<u8>>> {
        let headers = build_auth_headers(
            Some(&server.user_id),
            Some(&server.access_token),
            &self.device_name,
            &server.device_id,
        )
        .ok()?;
        let base = server.server_url.trim_end_matches('/');

        let candidates = [
            format!(
                "{base}/Videos/{item_id}/index.bif?MediaSourceId={media_source_id}&Width={preferred_w}&api_key={}",
                server.access_token
            ),
            format!(
                "{base}/Videos/{item_id}/Trickplay/{preferred_w}/index.bif?MediaSourceId={media_source_id}&api_key={}",
                server.access_token
            ),
            format!(
                "{base}/Videos/{item_id}/Trickplay/320/index.bif?MediaSourceId={media_source_id}&api_key={}",
                server.access_token
            ),
        ];

        for url in candidates {
            if let Ok(resp) = client.get(&url).headers(headers.clone()).send().await {
                if resp.status().is_success() {
                    // Cap BIF download at 24 MB safety ceiling
                    if resp.content_length().unwrap_or(0) <= 24 * 1024 * 1024 {
                        if let Ok(bytes) = resp.bytes().await {
                            if bytes.len() >= 72 && bytes[0..8] == ROKU_BIF_MAGIC {
                                return Some(Arc::new(bytes.to_vec()));
                            }
                        }
                    }
                }
            }
        }
        None
    }

    // =========================================================================
    // 3. Cross-Module Playback Negotiation & Progress Reporting Hooks
    // =========================================================================

    pub async fn resolve_playback_source(
        &self,
        request: PlaybackInfoRequest,
        ignore_ssl: bool,
    ) -> AppResult<ResolvedPlaybackSource> {
        let server = self.require_active_server().await?;
        let client = self.client_with_ignore_ssl(ignore_ssl).await?;

        let max_bitrate = request
            .max_streaming_bitrate
            .unwrap_or(DEFAULT_MAX_STREAMING_BITRATE);
        let start_ticks = request.start_time_ticks.unwrap_or(0).max(0);

        let mut query = vec![
            ("UserId", server.user_id.clone()),
            ("StartTimeTicks", start_ticks.to_string()),
            ("AutoOpenLiveStream", "true".to_string()),
            ("MaxStreamingBitrate", max_bitrate.to_string()),
        ];
        if let Some(ms_id) = request
            .media_source_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            query.push(("MediaSourceId", ms_id.to_string()));
        }
        if let Some(aid) = request.audio_stream_index.filter(|i| *i >= 0) {
            query.push(("AudioStreamIndex", aid.to_string()));
        }
        if let Some(sid) = request.subtitle_stream_index.filter(|i| *i >= 0) {
            query.push(("SubtitleStreamIndex", sid.to_string()));
        }

        let path = format!("Items/{}/PlaybackInfo", request.item_id.trim());
        let body = build_mpv_device_profile_body(max_bitrate);

        let raw_resp: RawPlaybackInfoResponse = match send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::POST,
            &path,
            &query,
            Some(&body),
        )
        .await
        {
            Ok(resp) => resp,
            Err(primary_err) => {
                // Fallback to item detail `MediaSources` if server does not expose `POST /PlaybackInfo`
                let detail_path = format!("Users/{}/Items/{}", server.user_id, request.item_id.trim());
                match send_emby_json::<RawEmbyItem>(
                    &client,
                    &server,
                    &self.device_name,
                    Method::GET,
                    &detail_path,
                    &[],
                    None,
                )
                .await
                {
                    Ok(item) if !item.media_sources.is_empty() => RawPlaybackInfoResponse {
                        media_sources: item.media_sources,
                        play_session_id: Some(Uuid::new_v4().simple().to_string()),
                        error_code: None,
                    },
                    _ => return Err(primary_err),
                }
            }
        };

        let resolved =
            build_resolved_playback_source(&server, &self.device_name, &request, raw_resp)?;

        {
            let mut sessions = self.active_sessions.write().await;
            sessions.insert(
                resolved.play_session_id.clone(),
                resolved.delivery_method.clone(),
            );
        }

        Ok(resolved)
    }

    pub async fn report_playing(
        &self,
        payload: PlaybackProgressPayload,
        ignore_ssl: bool,
    ) -> AppResult<()> {
        let server = self.require_active_server().await?;
        let client = self.client_with_ignore_ssl(ignore_ssl).await?;

        let body = build_emby_progress_body(&payload, false);
        send_emby_empty(
            &client,
            &server,
            &self.device_name,
            Method::POST,
            "Sessions/Playing",
            &[],
            Some(&body),
        )
        .await?;

        let _ = self.touch_last_watched(&server.id).await;
        Ok(())
    }

    pub async fn report_progress(
        &self,
        payload: PlaybackProgressPayload,
        ignore_ssl: bool,
    ) -> AppResult<()> {
        let server = self.require_active_server().await?;
        let client = self.client_with_ignore_ssl(ignore_ssl).await?;

        let body = build_emby_progress_body(&payload, true);
        send_emby_empty(
            &client,
            &server,
            &self.device_name,
            Method::POST,
            "Sessions/Playing/Progress",
            &[],
            Some(&body),
        )
        .await
    }

    pub async fn report_stopped(
        &self,
        payload: PlaybackStoppedPayload,
        ignore_ssl: bool,
    ) -> AppResult<()> {
        let server = self.require_active_server().await?;
        let client = self.client_with_ignore_ssl(ignore_ssl).await?;

        let body = json!({
            "ItemId": payload.item_id,
            "MediaSourceId": payload.media_source_id,
            "PlaySessionId": payload.play_session_id,
            "PositionTicks": payload.position_ticks.max(0),
        });

        send_emby_empty(
            &client,
            &server,
            &self.device_name,
            Method::POST,
            "Sessions/Playing/Stopped",
            &[],
            Some(&body),
        )
        .await?;

        // Clean up active server-side ffmpeg transcode workers if session used Transcode
        let was_transcode = {
            let mut sessions = self.active_sessions.write().await;
            sessions
                .remove(&payload.play_session_id)
                .is_some_and(|m| m.eq_ignore_ascii_case("Transcode"))
        };

        if was_transcode && !payload.play_session_id.trim().is_empty() {
            let cleanup_query = vec![
                ("DeviceId", server.device_id.clone()),
                ("PlaySessionId", payload.play_session_id.clone()),
            ];
            let _ = send_emby_empty(
                &client,
                &server,
                &self.device_name,
                Method::DELETE,
                "Videos/ActiveEncodings",
                &cleanup_query,
                None,
            )
            .await;
        }

        let _ = self.touch_last_watched(&server.id).await;
        Ok(())
    }

    /// Resolves intro/outro/recap/preview segments for an item from Emby/Jellyfin markers,
    /// chapter names, and optional public databases (IntroDB / AniSkip).
    pub async fn get_media_segments(
        &self,
        network: &NetworkSettings,
        item_id: &str,
        duration_seconds: Option<f64>,
        use_online_db: bool,
    ) -> AppResult<MediaSegmentsResult> {
        let clean_id = item_id.trim();
        if clean_id.is_empty() {
            return Ok(MediaSegmentsResult::default());
        }

        let server = self.require_active_server().await?;
        let cache_key = (server.id.clone(), clean_id.to_string(), use_online_db);
        if let Some(cached) = self.media_segments_cache.read().await.get(&cache_key).cloned() {
            return Ok(cached);
        }

        let client = self.client_for_network(network).await?;
        let path = format!("Users/{}/Items/{}", server.user_id, clean_id);
        let raw_item: RawEmbyItem = send_emby_json(
            &client,
            &server,
            &self.device_name,
            Method::GET,
            &path,
            &[],
            None,
        )
        .await?;
        let item = raw_item.into_item(&server.server_system_id);

        // Fetch Series ProviderIds once per series for Episode online DB matching (IntroDB / AniSkip).
        let series_provider_ids: Option<HashMap<String, String>> = if use_online_db
            && item.item_type.eq_ignore_ascii_case("Episode")
        {
            if let Some(series_id) = item.series_id.as_deref().filter(|s| !s.trim().is_empty()) {
                let s_key = (server.id.clone(), series_id.to_string());
                let cached_series = self.series_provider_cache.read().await.get(&s_key).cloned();
                if let Some(pids) = cached_series {
                    Some(pids)
                } else {
                    let s_path = format!("Users/{}/Items/{}", server.user_id, series_id);
                    if let Ok(raw_series) = send_emby_json::<RawEmbyItem>(
                        &client,
                        &server,
                        &self.device_name,
                        Method::GET,
                        &s_path,
                        &[],
                        None,
                    )
                    .await
                    {
                        let pids = raw_series.provider_ids;
                        let mut guard = self.series_provider_cache.write().await;
                        if guard.len() > 256 {
                            guard.clear();
                        }
                        guard.insert(s_key, pids.clone());
                        Some(pids)
                    } else {
                        None
                    }
                }
            } else {
                None
            }
        } else {
            None
        };

        let result = segments::resolve_media_segments_for_item(
            &client,
            &server,
            &self.device_name,
            network,
            &item,
            series_provider_ids.as_ref(),
            duration_seconds,
            use_online_db,
        )
        .await;

        {
            let mut guard = self.media_segments_cache.write().await;
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(cache_key, result.clone());
        }

        Ok(result)
    }
}

fn build_emby_progress_body(
    payload: &PlaybackProgressPayload,
    include_event_name: bool,
) -> serde_json::Value {
    let mut obj = serde_json::Map::new();
    obj.insert("ItemId".to_string(), json!(payload.item_id));
    obj.insert("MediaSourceId".to_string(), json!(payload.media_source_id));
    obj.insert("PlaySessionId".to_string(), json!(payload.play_session_id));
    obj.insert(
        "PlayMethod".to_string(),
        json!(payload.play_method.as_deref().unwrap_or("DirectPlay")),
    );
    obj.insert(
        "PositionTicks".to_string(),
        json!(payload.position_ticks.max(0)),
    );
    obj.insert("CanSeek".to_string(), json!(true));
    obj.insert("IsPaused".to_string(), json!(payload.is_paused));
    obj.insert("IsMuted".to_string(), json!(payload.is_muted));
    obj.insert(
        "VolumeLevel".to_string(),
        json!(payload.volume_level.unwrap_or(100).min(100)),
    );

    if let Some(aid) = payload.audio_stream_index.filter(|i| *i >= 0) {
        obj.insert("AudioStreamIndex".to_string(), json!(aid));
    }
    if let Some(sid) = payload.subtitle_stream_index.filter(|i| *i >= 0) {
        obj.insert("SubtitleStreamIndex".to_string(), json!(sid));
    }
    if include_event_name {
        obj.insert(
            "EventName".to_string(),
            json!(payload.event_name.as_deref().unwrap_or("TimeUpdate")),
        );
    }

    serde_json::Value::Object(obj)
}
