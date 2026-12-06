//! Multi-source Danmaku (弹幕) engine (`src-tauri/src/danmaku/`):
//! 1) Zero-config Bilibili PGC/UGC WBI + Deflate XML provider (`bilibili.rs`, works out-of-the-box with no API keys)
//! 2) Official DandanPlay Open API v2 client with `X-AppId` + `X-Timestamp` + `X-Signature` (SHA256+Base64) auth
//! 3) Local Bilibili `.xml` parser (`parser.rs`) and 1080p `[V4+ Styles]` `.ass` renderer (`ass.rs`)

pub mod ass;
pub mod bilibili;
pub mod commands;
pub mod models;
pub mod parser;

#[cfg(test)]
mod tests;

use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use base64::Engine as _;
use reqwest::{header::HeaderMap, Client};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use tokio::sync::RwLock;

use crate::{
    config::models::{NetworkProxyMode, NetworkSettings},
    emby::client::build_http_client_with_network,
    error::{AppError, AppResult},
};

use ass::render_danmaku_to_ass_string;
use bilibili::{
    fetch_bilibili_cid_comments, fetch_bilibili_session, search_bilibili_episodes,
    CachedBiliSession, BILIBILI_CID_OFFSET,
};
use models::{
    DanmakuAutoMatchRequest, DanmakuComment, DanmakuLoadResult, DanmakuMatchCandidate,
    DanmakuRenderAssRequest, DanmakuSettings, DanmakuSourceKind,
};
use parser::{parse_bilibili_xml_str, parse_dandan_comment};

const DEFAULT_DANDAN_BASE_URL: &str = "https://api.dandanplay.net";
const DANMAKU_USER_AGENT: &str = "Embyv/0.2.1";

/// Computes DandanPlay Open API v2 `X-Signature`:
/// `Base64(SHA256(format!("{app_id}{timestamp}{lowercase_path}{app_secret}")))`
pub fn compute_dandan_signature(
    app_id: &str,
    timestamp: i64,
    api_path: &str,
    app_secret: &str,
) -> String {
    let lower_path = api_path.trim().to_ascii_lowercase();
    let payload = format!("{app_id}{timestamp}{lower_path}{app_secret}");
    let digest = Sha256::digest(payload.as_bytes());
    base64::engine::general_purpose::STANDARD.encode(digest)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDandanMatchItem {
    #[serde(default)]
    episode_id: i64,
    anime_id: Option<i64>,
    #[serde(default)]
    anime_title: String,
    #[serde(default)]
    episode_title: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDandanMatchResponse {
    #[serde(default)]
    is_matched: bool,
    #[serde(default)]
    matches: Vec<RawDandanMatchItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDandanSearchEpisode {
    #[serde(default)]
    episode_id: i64,
    #[serde(default)]
    episode_title: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDandanSearchAnime {
    anime_id: Option<i64>,
    #[serde(default)]
    anime_title: String,
    #[serde(default)]
    episodes: Vec<RawDandanSearchEpisode>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDandanSearchResponse {
    #[serde(default)]
    animes: Vec<RawDandanSearchAnime>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawDandanCommentItem {
    #[serde(default)]
    p: String,
    #[serde(default)]
    m: String,
}

#[derive(Debug, Clone, Deserialize)]
struct RawDandanCommentResponse {
    #[serde(default)]
    comments: Vec<RawDandanCommentItem>,
}

pub struct DanmakuState {
    pub danmaku_cache_dir: PathBuf,
    network_cache: RwLock<NetworkSettings>,
    bili_session_cache: RwLock<Option<CachedBiliSession>>,
}

impl DanmakuState {
    pub fn init(cache_dir: PathBuf) -> AppResult<Self> {
        let danmaku_cache_dir = cache_dir.join("danmaku");
        fs::create_dir_all(&danmaku_cache_dir)?;

        Ok(Self {
            danmaku_cache_dir,
            network_cache: RwLock::new(NetworkSettings {
                ignore_ssl: true,
                proxy_mode: NetworkProxyMode::System,
                proxy_address: "DIRECT".to_string(),
            }),
            bili_session_cache: RwLock::new(None),
        })
    }

    pub async fn sync_network(&self, network: &NetworkSettings) {
        let mut guard = self.network_cache.write().await;
        *guard = network.clone();
    }

    async fn build_client(&self, ignore_ssl: bool) -> AppResult<Client> {
        let mut net = self.network_cache.read().await.clone();
        net.ignore_ssl = ignore_ssl;
        build_http_client_with_network(&net)
    }

    async fn get_or_refresh_bili_session(&self, client: &Client) -> AppResult<CachedBiliSession> {
        {
            let guard = self.bili_session_cache.read().await;
            if let Some(existing) = guard.as_ref() {
                if existing.is_fresh() {
                    return Ok(existing.clone());
                }
            }
        }
        let fresh = fetch_bilibili_session(client).await?;
        {
            let mut guard = self.bili_session_cache.write().await;
            *guard = Some(fresh.clone());
        }
        Ok(fresh)
    }

    fn resolve_api_base(settings: &DanmakuSettings) -> String {
        let raw = settings.api_base_url.trim().trim_end_matches('/');
        if raw.is_empty() {
            DEFAULT_DANDAN_BASE_URL.to_string()
        } else {
            raw.to_string()
        }
    }

    /// Returns `true` when DandanPlay can be queried without `403 Forbidden`:
    /// either `dandan_app_id` + `dandan_app_secret` are configured, OR `api_base_url` points to a custom proxy.
    pub fn is_dandan_usable(settings: &DanmakuSettings) -> bool {
        let has_keys = !settings.dandan_app_id.trim().is_empty()
            && !settings.dandan_app_secret.trim().is_empty();
        if has_keys {
            return true;
        }
        let base_lower = Self::resolve_api_base(settings).to_ascii_lowercase();
        !base_lower.contains("api.dandanplay.net")
    }

    fn dandan_headers(settings: &DanmakuSettings, api_path: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(
            reqwest::header::ACCEPT,
            "application/json".parse().unwrap(),
        );
        headers.insert(
            reqwest::header::USER_AGENT,
            DANMAKU_USER_AGENT.parse().unwrap(),
        );

        let app_id = settings.dandan_app_id.trim();
        let app_secret = settings.dandan_app_secret.trim();
        if !app_id.is_empty() && !app_secret.is_empty() {
            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs() as i64;
            let sig = compute_dandan_signature(app_id, ts, api_path, app_secret);
            if let Ok(id_val) = app_id.parse() {
                headers.insert("X-AppId", id_val);
            }
            if let Ok(ts_val) = ts.to_string().parse() {
                headers.insert("X-Timestamp", ts_val);
            }
            if let Ok(sig_val) = sig.parse() {
                headers.insert("X-Signature", sig_val);
            }
        }

        headers
    }

    /// Writes a rendered `.ass` file atomically inside `<cacheDir>/danmaku/danmaku_<hash>.ass`.
    pub fn write_ass_to_cache(
        &self,
        comments: &[DanmakuComment],
        settings: &DanmakuSettings,
        video_width: u32,
        video_height: u32,
        tag_hint: &str,
    ) -> AppResult<String> {
        fs::create_dir_all(&self.danmaku_cache_dir)?;
        let ass_text = render_danmaku_to_ass_string(comments, settings, video_width, video_height);

        let mut hasher = Sha256::new();
        hasher.update(tag_hint.as_bytes());
        hasher.update(b"|");
        hasher.update(comments.len().to_le_bytes());
        hasher.update(settings.font_family.as_bytes());
        hasher.update(settings.font_size.to_le_bytes());
        hasher.update(settings.delay_seconds.to_bits().to_le_bytes());
        hasher.update(settings.rows_scroll.to_le_bytes());
        hasher.update(settings.rows_top.to_le_bytes());
        hasher.update(settings.rows_bottom.to_le_bytes());
        hasher.update(settings.scale.to_bits().to_le_bytes());
        hasher.update(settings.gap.to_le_bytes());
        hasher.update(settings.opacity.to_le_bytes());
        hasher.update(settings.speed.to_bits().to_le_bytes());
        let digest = hasher.finalize();
        let short_hex: String = digest.iter().take(8).map(|b| format!("{b:02x}")).collect();

        let target_path = self.danmaku_cache_dir.join(format!("danmaku_{short_hex}.ass"));
        let tmp_path = self
            .danmaku_cache_dir
            .join(format!("danmaku_{short_hex}.ass.tmp"));
        fs::write(&tmp_path, ass_text.as_bytes())?;
        if fs::rename(&tmp_path, &target_path).is_err() {
            fs::write(&target_path, ass_text.as_bytes())?;
            let _ = fs::remove_file(&tmp_path);
        }

        Ok(normalize_forward_slash_path(&target_path))
    }

    pub async fn auto_match(
        &self,
        request: DanmakuAutoMatchRequest,
        settings: &DanmakuSettings,
        ignore_ssl: bool,
    ) -> AppResult<DanmakuLoadResult> {
        let client = self.build_client(ignore_ssl).await?;
        let video_w = request.video_width.unwrap_or(1920);
        let video_h = request.video_height.unwrap_or(1080);
        let write_ass = request.generate_ass_for_mpv.unwrap_or(false);

        let mut all_candidates: Vec<DanmakuMatchCandidate> = Vec::new();
        let mut diag_notes: Vec<String> = Vec::new();

        // 1. Try DandanPlay first ONLY if AppId+AppSecret or a custom `danmu_api` URL is configured
        if Self::is_dandan_usable(settings) {
            match self
                .try_dandan_auto_match(&client, &request, settings, video_w, video_h, write_ass)
                .await
            {
                Ok(Some(res)) if !res.comments.is_empty() => return Ok(res),
                Ok(Some(empty_res)) => {
                    all_candidates.extend(empty_res.candidates);
                    diag_notes.push("弹弹Play匹配到的剧集暂无弹幕，正在回退尝试 Bilibili 弹幕源".to_string());
                }
                Ok(None) => {}
                Err(err) => {
                    diag_notes.push(format!("弹弹Play请求失败 ({err})，已回退至 Bilibili 弹幕源"));
                }
            }
        }

        // 2. Zero-Config Bilibili PGC/UGC Provider (works out-of-the-box with no API keys!)
        let search_kw = extract_primary_search_title(&request);
        if search_kw.is_empty() {
            return Ok(DanmakuLoadResult::empty(Some(
                "缺少可匹配的片名信息，请在弹幕设置第 2 页手动输入番剧/片名搜索".to_string(),
            )));
        }

        match self.get_or_refresh_bili_session(&client).await {
            Ok(session) => {
                match search_bilibili_episodes(
                    &client,
                    &session,
                    &search_kw,
                    request.season_number,
                    request.episode_number,
                    2,
                )
                .await
                {
                    Ok(bili_cands) if !bili_cands.is_empty() => {
                        let winner = bili_cands[0].clone();
                        for c in bili_cands {
                            if !all_candidates.iter().any(|x| x.episode_id == c.episode_id) {
                                all_candidates.push(c);
                            }
                        }

                        let cid = winner.episode_id - BILIBILI_CID_OFFSET;
                        let cookie = session.cookie_header();
                        match fetch_bilibili_cid_comments(&client, Some(&cookie), cid).await {
                            Ok(comments) => {
                                let ass_file_path = if write_ass && !comments.is_empty() {
                                    self.write_ass_to_cache(
                                        &comments,
                                        settings,
                                        video_w,
                                        video_h,
                                        &format!("bili_{cid}"),
                                    )
                                    .ok()
                                } else {
                                    None
                                };
                                let count = comments.len();
                                return Ok(DanmakuLoadResult {
                                    matched: true,
                                    source: DanmakuSourceKind::Bilibili,
                                    episode_id: Some(winner.episode_id),
                                    anime_title: Some(winner.anime_title.clone()),
                                    episode_title: Some(winner.episode_title.clone()),
                                    comments,
                                    ass_file_path,
                                    candidates: all_candidates,
                                    status_message: Some(format!(
                                        "已匹配 {} · {}（共 {} 条弹幕）",
                                        winner.anime_title, winner.episode_title, count
                                    )),
                                });
                            }
                            Err(err) => {
                                diag_notes.push(format!("Bilibili 弹幕下载失败: {err}"));
                            }
                        }
                    }
                    Ok(_) => {
                        diag_notes.push(format!(
                            "未在 Bilibili 找到「{search_kw}」对应剧集，可在弹幕设置中手动搜索或加载本地 XML"
                        ));
                    }
                    Err(err) => {
                        diag_notes.push(format!("Bilibili 剧集检索失败: {err}"));
                    }
                }
            }
            Err(err) => {
                diag_notes.push(format!("初始化 Bilibili 弹幕会话失败: {err}"));
            }
        }

        let status = if diag_notes.is_empty() {
            format!("未找到「{search_kw}」的匹配弹幕，可在弹幕设置第 2 页手动搜索或导入 XML")
        } else {
            diag_notes.join("；")
        };

        Ok(DanmakuLoadResult {
            matched: false,
            source: DanmakuSourceKind::None,
            episode_id: None,
            anime_title: None,
            episode_title: None,
            comments: Vec::new(),
            ass_file_path: None,
            candidates: all_candidates,
            status_message: Some(status),
        })
    }

    async fn try_dandan_auto_match(
        &self,
        client: &Client,
        request: &DanmakuAutoMatchRequest,
        settings: &DanmakuSettings,
        video_w: u32,
        video_h: u32,
        write_ass: bool,
    ) -> AppResult<Option<DanmakuLoadResult>> {
        let base = Self::resolve_api_base(settings);
        let synthesized_file_name = build_match_file_name(request);
        let mut candidates: Vec<DanmakuMatchCandidate> = Vec::new();
        let mut chosen: Option<DanmakuMatchCandidate> = None;

        if !synthesized_file_name.is_empty() {
            let api_path = "/api/v2/match";
            let match_url = format!("{base}{api_path}");
            let match_body = json!({
                "fileName": synthesized_file_name,
                "fileHash": "00000000000000000000000000000000",
                "fileSize": request.file_size_bytes.unwrap_or(0),
                "videoDuration": request.duration_seconds.unwrap_or(0.0).max(0.0).round() as i64,
                "matchMode": "fileNameOnly"
            });

            let resp = client
                .post(&match_url)
                .headers(Self::dandan_headers(settings, api_path))
                .json(&match_body)
                .send()
                .await?;

            if resp.status().as_u16() == 403 {
                return Err(AppError::EmbyApi(
                    "弹弹Play官方接口返回 403（需配置 AppId 与 AppSecret）".to_string(),
                ));
            }
            if resp.status().is_success() {
                if let Ok(parsed) = resp.json::<RawDandanMatchResponse>().await {
                    for (idx, m) in parsed.matches.into_iter().enumerate() {
                        if m.episode_id > 0 {
                            candidates.push(DanmakuMatchCandidate {
                                episode_id: m.episode_id,
                                anime_id: m.anime_id,
                                anime_title: m.anime_title,
                                episode_title: m.episode_title,
                                provider: "dandanplay".to_string(),
                                confidence: Some(if parsed.is_matched && idx == 0 {
                                    1.0
                                } else {
                                    (0.9 - (idx as f64) * 0.05).max(0.3)
                                }),
                            });
                        }
                    }
                    if let Some(first) = candidates.first() {
                        chosen = Some(first.clone());
                    }
                }
            }
        }

        if chosen.is_none() {
            let search_kw = extract_primary_search_title(request);
            if !search_kw.is_empty() {
                if let Ok(found) = self
                    .search_dandan_with_client(client, settings, &base, &search_kw, request.episode_number)
                    .await
                {
                    if let Some(best) = pick_best_episode_candidate(&found, request.episode_number) {
                        chosen = Some(best);
                    }
                    for c in found {
                        if !candidates.iter().any(|existing| existing.episode_id == c.episode_id) {
                            candidates.push(c);
                        }
                    }
                }
            }
        }

        let Some(winner) = chosen else {
            return Ok(None);
        };

        let comments = self
            .fetch_dandan_episode_comments(client, settings, &base, winner.episode_id)
            .await?;

        let ass_file_path = if write_ass && !comments.is_empty() {
            self.write_ass_to_cache(
                &comments,
                settings,
                video_w,
                video_h,
                &format!("ep_{}", winner.episode_id),
            )
            .ok()
        } else {
            None
        };

        let count = comments.len();
        Ok(Some(DanmakuLoadResult {
            matched: true,
            source: DanmakuSourceKind::Dandanplay,
            episode_id: Some(winner.episode_id),
            anime_title: Some(winner.anime_title.clone()),
            episode_title: Some(winner.episode_title.clone()),
            comments,
            ass_file_path,
            candidates,
            status_message: Some(format!(
                "已从弹弹Play匹配《{}》{}（共 {} 条弹幕）",
                winner.anime_title, winner.episode_title, count
            )),
        }))
    }

    pub async fn search(
        &self,
        keyword: &str,
        episode_number: Option<u32>,
        settings: &DanmakuSettings,
        ignore_ssl: bool,
    ) -> AppResult<Vec<DanmakuMatchCandidate>> {
        let clean = keyword.trim();
        if clean.is_empty() {
            return Ok(Vec::new());
        }
        let client = self.build_client(ignore_ssl).await?;
        let mut merged: Vec<DanmakuMatchCandidate> = Vec::new();

        // 1. Always search zero-config Bilibili PGC + UGC
        if let Ok(session) = self.get_or_refresh_bili_session(&client).await {
            if let Ok(bili_list) =
                search_bilibili_episodes(&client, &session, clean, None, episode_number, 3).await
            {
                merged.extend(bili_list);
            }
        }

        // 2. Also query DandanPlay if configured (AppId+AppSecret or custom proxy URL)
        if Self::is_dandan_usable(settings) {
            let base = Self::resolve_api_base(settings);
            if let Ok(dd_list) = self
                .search_dandan_with_client(&client, settings, &base, clean, episode_number)
                .await
            {
                merged.extend(dd_list);
            }
        }

        Ok(merged)
    }

    async fn search_dandan_with_client(
        &self,
        client: &Client,
        settings: &DanmakuSettings,
        base: &str,
        keyword: &str,
        episode_number: Option<u32>,
    ) -> AppResult<Vec<DanmakuMatchCandidate>> {
        let api_path = "/api/v2/search/episodes";
        let url = format!("{base}{api_path}");
        let mut query = vec![("anime", keyword.to_string())];
        if let Some(ep) = episode_number.filter(|n| *n > 0) {
            query.push(("episode", ep.to_string()));
        }

        let resp = client
            .get(&url)
            .headers(Self::dandan_headers(settings, api_path))
            .query(&query)
            .send()
            .await?;

        if !resp.status().is_success() {
            return Err(AppError::EmbyApi(format!(
                "弹幕搜索接口返回状态码: {}",
                resp.status().as_u16()
            )));
        }

        let parsed: RawDandanSearchResponse = resp.json().await.map_err(|e| {
            AppError::Internal(format!("解析弹弹Play搜索响应失败: {e}"))
        })?;

        let mut out = Vec::new();
        for anime in parsed.animes {
            for ep in anime.episodes {
                if ep.episode_id > 0 {
                    out.push(DanmakuMatchCandidate {
                        episode_id: ep.episode_id,
                        anime_id: anime.anime_id,
                        anime_title: anime.anime_title.clone(),
                        episode_title: ep.episode_title,
                        provider: "dandanplay".to_string(),
                        confidence: None,
                    });
                }
            }
        }
        Ok(out)
    }

    pub async fn load_episode(
        &self,
        episode_id: i64,
        anime_title: Option<String>,
        episode_title: Option<String>,
        generate_ass: bool,
        settings: &DanmakuSettings,
        ignore_ssl: bool,
    ) -> AppResult<DanmakuLoadResult> {
        if episode_id <= 0 {
            return Err(AppError::InvalidInput("无效的弹幕剧集 ID".to_string()));
        }
        let client = self.build_client(ignore_ssl).await?;

        // Namespaced Bilibili CID (`episode_id >= BILIBILI_CID_OFFSET`)
        if episode_id >= BILIBILI_CID_OFFSET {
            let cid = episode_id - BILIBILI_CID_OFFSET;
            let cookie = self
                .get_or_refresh_bili_session(&client)
                .await
                .ok()
                .map(|s| s.cookie_header());
            let comments = fetch_bilibili_cid_comments(&client, cookie.as_deref(), cid).await?;
            let ass_file_path = if generate_ass && !comments.is_empty() {
                self.write_ass_to_cache(&comments, settings, 1920, 1080, &format!("bili_{cid}"))
                    .ok()
            } else {
                None
            };
            let count = comments.len();
            return Ok(DanmakuLoadResult {
                matched: true,
                source: DanmakuSourceKind::Bilibili,
                episode_id: Some(episode_id),
                anime_title: anime_title.clone(),
                episode_title: episode_title.clone(),
                comments,
                ass_file_path,
                candidates: Vec::new(),
                status_message: Some(format!("已从 Bilibili 加载共 {count} 条弹幕")),
            });
        }

        // DandanPlay `episodeId`
        let base = Self::resolve_api_base(settings);
        let comments = self
            .fetch_dandan_episode_comments(&client, settings, &base, episode_id)
            .await?;

        let ass_file_path = if generate_ass && !comments.is_empty() {
            self.write_ass_to_cache(
                &comments,
                settings,
                1920,
                1080,
                &format!("ep_{episode_id}"),
            )
            .ok()
        } else {
            None
        };

        let count = comments.len();
        Ok(DanmakuLoadResult {
            matched: true,
            source: DanmakuSourceKind::Dandanplay,
            episode_id: Some(episode_id),
            anime_title,
            episode_title,
            comments,
            ass_file_path,
            candidates: Vec::new(),
            status_message: Some(format!("已从弹弹Play加载共 {count} 条弹幕")),
        })
    }

    async fn fetch_dandan_episode_comments(
        &self,
        client: &Client,
        settings: &DanmakuSettings,
        base: &str,
        episode_id: i64,
    ) -> AppResult<Vec<DanmakuComment>> {
        let api_path = format!("/api/v2/comment/{episode_id}");
        let url = format!("{base}{api_path}");
        let query = [("withRelated", "true"), ("chConvert", "1")];
        let resp = client
            .get(&url)
            .headers(Self::dandan_headers(settings, &api_path))
            .query(&query)
            .send()
            .await?;

        if !resp.status().is_success() {
            return Err(AppError::Internal(format!(
                "获取弹幕列表失败 (HTTP {})",
                resp.status().as_u16()
            )));
        }

        let raw: RawDandanCommentResponse = resp.json().await.map_err(|e| {
            AppError::Internal(format!("解析弹幕列表 JSON 失败: {e}"))
        })?;

        let mut comments: Vec<DanmakuComment> = raw
            .comments
            .into_iter()
            .filter_map(|c| parse_dandan_comment(&c.p, &c.m))
            .collect();

        comments.sort_by(|a, b| {
            a.time_seconds
                .partial_cmp(&b.time_seconds)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        Ok(comments)
    }

    pub fn parse_xml(
        &self,
        xml_path: &str,
        generate_ass: bool,
        settings: &DanmakuSettings,
    ) -> AppResult<DanmakuLoadResult> {
        let path = Path::new(xml_path.trim());
        if !path.is_file() {
            return Err(AppError::InvalidInput(format!(
                "XML 弹幕文件不存在: {}",
                path.display()
            )));
        }

        let bytes = fs::read(path)?;
        let text = String::from_utf8_lossy(&bytes);
        let clean_xml = text.trim_start_matches('\u{feff}');
        let comments = parse_bilibili_xml_str(clean_xml)?;

        let file_stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("本地弹幕")
            .to_string();

        let ass_file_path = if generate_ass && !comments.is_empty() {
            self.write_ass_to_cache(
                &comments,
                settings,
                1920,
                1080,
                &format!("xml_{file_stem}"),
            )
            .ok()
        } else {
            None
        };

        let count = comments.len();
        Ok(DanmakuLoadResult {
            matched: true,
            source: DanmakuSourceKind::LocalXml,
            episode_id: None,
            anime_title: Some("本地 XML 弹幕".to_string()),
            episode_title: Some(file_stem.clone()),
            comments,
            ass_file_path,
            candidates: Vec::new(),
            status_message: Some(format!("已导入本地 XML《{file_stem}》共 {count} 条弹幕")),
        })
    }

    pub fn render_ass(
        &self,
        request: DanmakuRenderAssRequest,
        settings: &DanmakuSettings,
    ) -> AppResult<String> {
        let w = request.video_width.unwrap_or(1920);
        let h = request.video_height.unwrap_or(1080);
        let tag = request
            .output_tag
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("custom");
        self.write_ass_to_cache(&request.comments, settings, w, h, tag)
    }
}

fn extract_primary_search_title(req: &DanmakuAutoMatchRequest) -> String {
    if let Some(series) = req
        .series_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return bilibili::clean_bilibili_keyword(series);
    }
    if let Some(title) = req
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return bilibili::clean_bilibili_keyword(title);
    }
    let raw_file = req.file_name.trim();
    if !raw_file.is_empty() && !raw_file.starts_with("original.") {
        return bilibili::clean_bilibili_keyword(strip_extension(raw_file));
    }
    String::new()
}

fn build_match_file_name(req: &DanmakuAutoMatchRequest) -> String {
    if let Some(series) = req.series_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        match (req.season_number, req.episode_number) {
            (Some(s), Some(e)) if s > 0 && e > 0 => return format!("{series} S{s:02}E{e:02}"),
            (_, Some(e)) if e > 0 => return format!("{series} {e:02}"),
            _ => {}
        }
    }
    let raw_file = req.file_name.trim();
    if !raw_file.is_empty() && !raw_file.starts_with("original.") {
        return strip_extension(raw_file).to_string();
    }
    req.title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(raw_file)
        .to_string()
}

fn strip_extension(name: &str) -> &str {
    if let Some((stem, ext)) = name.rsplit_once('.') {
        if !stem.is_empty() && ext.len() <= 5 && ext.chars().all(|c| c.is_ascii_alphanumeric()) {
            return stem;
        }
    }
    name
}

fn pick_best_episode_candidate(
    candidates: &[DanmakuMatchCandidate],
    wanted_ep: Option<u32>,
) -> Option<DanmakuMatchCandidate> {
    if let Some(ep) = wanted_ep.filter(|n| *n > 0) {
        let ep_padded = format!("{ep:02}");
        let ep_plain = format!("第{ep}");
        if let Some(exact) = candidates.iter().find(|c| {
            c.episode_title.contains(&ep_plain)
                || c.episode_title.contains(&format!(" {ep_padded} "))
                || c.episode_title.starts_with(&format!("第{ep_padded}"))
        }) {
            return Some(exact.clone());
        }
    }
    candidates.first().cloned()
}

fn normalize_forward_slash_path(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('\\', "/");
    raw.strip_prefix("//?/").unwrap_or(&raw).to_string()
}
