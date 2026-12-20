//! Multi-source media segment detection (Intro / Outro / Recap / Preview).
//!
//! Priority order per segment kind:
//! 1. Emby native chapter markers (`MarkerType`: `IntroStart`, `IntroEnd`, `CreditsStart`)
//! 2. Jellyfin 10.10+ `/MediaSegments/{itemId}` API (when connected to Jellyfin)
//! 3. Chapter title keyword matching (`OP`, `Opening`, `Intro`, `ED`, `Credits`, `Outro`, `Recap`, `片头`, `片尾`, ...)
//! 4. Public crowdsourced IntroDB (`https://api.introdb.app/segments`)
//! 5. Public anime AniSkip (`https://api.aniskip.com/v2/skip-times/{mal_id}/{episode}`)
//!    with automatic TMDB/IMDb/TVDB -> MAL/IMDb mapping via `arm.haglund.dev`.

use std::{collections::HashMap, time::Duration};

use reqwest::{Client, Method};
use serde::Deserialize;

use crate::{
    config::models::NetworkSettings,
    emby::{
        client::{build_http_client_with_network, send_emby_json},
        models::{
            EmbyChapter, EmbyItem, EmbyServerAccount, MediaSegment, MediaSegmentKind,
            MediaSegmentSource, MediaSegmentsResult, ServerProtocol,
        },
        ticks_to_seconds,
    },
};

const INTRODB_API_BASE: &str = "https://api.introdb.app";
const ANISKIP_API_BASE: &str = "https://api.aniskip.com";
const ARM_API_BASE: &str = "https://arm.haglund.dev";

pub fn default_segment_label(kind: MediaSegmentKind) -> &'static str {
    match kind {
        MediaSegmentKind::Intro => "片头",
        MediaSegmentKind::Outro => "片尾",
        MediaSegmentKind::Recap => "前情提要",
        MediaSegmentKind::Preview => "下集预告",
    }
}

fn source_priority(source: MediaSegmentSource) -> u8 {
    match source {
        MediaSegmentSource::EmbyMarker => 5,
        MediaSegmentSource::JellyfinApi => 4,
        MediaSegmentSource::ChapterName => 3,
        MediaSegmentSource::IntroDb => 2,
        MediaSegmentSource::AniSkip => 1,
    }
}

/// Validates and clamps a candidate segment against optional total video duration.
pub fn normalize_segment(
    kind: MediaSegmentKind,
    start_seconds: f64,
    end_seconds: f64,
    duration_seconds: Option<f64>,
    source: MediaSegmentSource,
) -> Option<MediaSegment> {
    if !start_seconds.is_finite() || !end_seconds.is_finite() {
        return None;
    }
    let start = start_seconds.max(0.0);
    let mut end = end_seconds;

    if let Some(dur) = duration_seconds.filter(|d| d.is_finite() && *d > 10.0) {
        if start >= dur - 2.0 {
            return None;
        }
        if end > dur {
            end = dur;
        }
    }

    let len = end - start;
    if len < 4.0 {
        return None;
    }

    let max_len = match kind {
        MediaSegmentKind::Intro | MediaSegmentKind::Recap | MediaSegmentKind::Preview => 360.0,
        MediaSegmentKind::Outro => 720.0,
    };
    if len > max_len {
        return None;
    }

    Some(MediaSegment {
        kind,
        start_seconds: (start * 1000.0).round() / 1000.0,
        end_seconds: (end * 1000.0).round() / 1000.0,
        source,
        label: default_segment_label(kind).to_string(),
    })
}

/// Extracts segments from Emby native `Chapters[].MarkerType` (`IntroStart`, `IntroEnd`, `CreditsStart`).
pub fn extract_emby_marker_segments(
    chapters: &[EmbyChapter],
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    if chapters.is_empty() {
        return Vec::new();
    }

    let mut sorted: Vec<&EmbyChapter> = chapters.iter().collect();
    sorted.sort_by_key(|c| c.start_position_ticks);

    let mut out = Vec::new();
    let mut intro_start: Option<(usize, f64)> = None;
    let mut credits_start: Option<(usize, f64)> = None;

    for (idx, ch) in sorted.iter().enumerate() {
        let marker = ch
            .marker_type
            .as_deref()
            .map(|m| m.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let secs = ticks_to_seconds(ch.start_position_ticks);

        match marker.as_str() {
            "introstart" => {
                if intro_start.is_none() {
                    intro_start = Some((idx, secs));
                }
            }
            "introend" => {
                if let Some((_, start_s)) = intro_start.take() {
                    if let Some(seg) = normalize_segment(
                        MediaSegmentKind::Intro,
                        start_s,
                        secs,
                        duration_seconds,
                        MediaSegmentSource::EmbyMarker,
                    ) {
                        out.push(seg);
                    }
                }
            }
            "creditsstart" | "outrostart" => {
                if credits_start.is_none() {
                    credits_start = Some((idx, secs));
                }
            }
            "creditsend" | "outroend" => {
                if let Some((_, start_s)) = credits_start.take() {
                    if let Some(seg) = normalize_segment(
                        MediaSegmentKind::Outro,
                        start_s,
                        secs,
                        duration_seconds,
                        MediaSegmentSource::EmbyMarker,
                    ) {
                        out.push(seg);
                    }
                }
            }
            _ => {}
        }
    }

    // If `IntroStart` had no explicit `IntroEnd`, fall back to the immediately following chapter.
    if let Some((idx, start_s)) = intro_start {
        if let Some(next_ch) = sorted.get(idx + 1) {
            let next_s = ticks_to_seconds(next_ch.start_position_ticks);
            if let Some(seg) = normalize_segment(
                MediaSegmentKind::Intro,
                start_s,
                next_s,
                duration_seconds,
                MediaSegmentSource::EmbyMarker,
            ) {
                out.push(seg);
            }
        }
    }

    // `CreditsStart` typically has no `CreditsEnd` — runs to the end of the episode/movie.
    if let Some((idx, start_s)) = credits_start {
        let end_s = sorted
            .get(idx + 1)
            .map(|c| ticks_to_seconds(c.start_position_ticks))
            .filter(|next_s| *next_s > start_s + 5.0)
            .or(duration_seconds)
            .unwrap_or(start_s + 90.0);
        if let Some(seg) = normalize_segment(
            MediaSegmentKind::Outro,
            start_s,
            end_s,
            duration_seconds,
            MediaSegmentSource::EmbyMarker,
        ) {
            out.push(seg);
        }
    }

    out
}

/// Classifies a chapter title into a skippable `MediaSegmentKind` if it matches known OP/ED/Recap/Preview labels.
pub fn classify_chapter_title(raw_title: &str) -> Option<MediaSegmentKind> {
    let trimmed = raw_title.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Quick Chinese substring checks
    if trimmed.contains("片头") {
        return Some(MediaSegmentKind::Intro);
    }
    if trimmed.contains("片尾") || trimmed.contains("演职员表") || trimmed.contains("制作人员") {
        return Some(MediaSegmentKind::Outro);
    }
    if trimmed.contains("前情提要") || trimmed.contains("上集回顾") || trimmed.contains("剧情回顾") {
        return Some(MediaSegmentKind::Recap);
    }
    if trimmed.contains("下集预告") || trimmed == "预告" || trimmed.ends_with("预告") {
        return Some(MediaSegmentKind::Preview);
    }

    // Normalize ASCII title: lowercase, strip leading/trailing brackets/punctuation
    let lower = trimmed.to_ascii_lowercase();
    let cleaned = lower
        .trim_matches(|c: char| matches!(c, '[' | ']' | '(' | ')' | '{' | '}' | '-' | '_' | ':' | ' '))
        .trim();
    if cleaned.is_empty() {
        return None;
    }

    // Reject generic auto-generated chapters like "Chapter 1" / "章节 1"
    if cleaned.starts_with("chapter") || cleaned.starts_with("part ") || cleaned.starts_with("scene") {
        return None;
    }

    // Exact matches
    match cleaned {
        "op" | "op1" | "op2" | "opening" | "opening theme" | "opening credits"
        | "opening sequence" | "opening song" | "intro" | "introduction" | "title sequence"
        | "theme song" | "main title" | "main titles" => return Some(MediaSegmentKind::Intro),

        "ed" | "ed1" | "ed2" | "ending" | "ending theme" | "ending credits" | "ending song"
        | "outro" | "credits" | "end credits" | "closing" | "closing credits"
        | "closing theme" | "staff roll" => return Some(MediaSegmentKind::Outro),

        "recap" | "previously" | "previously on" | "last time" => {
            return Some(MediaSegmentKind::Recap)
        }

        "preview" | "next episode" | "next episode preview" | "next time" | "teaser" => {
            return Some(MediaSegmentKind::Preview)
        }
        _ => {}
    }

    // Short prefixed labels like `"OP - Title"`, `"ED: Song Name"`, `"Intro (Theme)"`, `"Credits - ..."`
    let tokens: Vec<&str> = cleaned
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();
    if tokens.is_empty() || tokens.len() > 6 {
        return None;
    }

    match tokens[0] {
        "op" | "intro" | "opening" => {
            // Avoid matching narrative titles like "Opening the Door"
            if tokens.len() == 1
                || matches!(
                    tokens[1],
                    "theme" | "song" | "credits" | "sequence" | "title" | "1" | "2" | "3"
                )
                || cleaned.starts_with("op ")
                || cleaned.starts_with("op:")
                || cleaned.starts_with("op-")
                || cleaned.starts_with("intro ")
                || cleaned.starts_with("intro:")
                || cleaned.starts_with("intro-")
            {
                return Some(MediaSegmentKind::Intro);
            }
        }
        "ed" | "outro" | "ending" | "credits" | "closing" => {
            if tokens.len() == 1
                || matches!(
                    tokens[1],
                    "theme" | "song" | "credits" | "sequence" | "roll" | "1" | "2" | "3"
                )
                || cleaned.starts_with("ed ")
                || cleaned.starts_with("ed:")
                || cleaned.starts_with("ed-")
                || cleaned.starts_with("outro ")
                || cleaned.starts_with("outro:")
                || cleaned.starts_with("credits ")
            {
                return Some(MediaSegmentKind::Outro);
            }
        }
        "recap" | "previously" => return Some(MediaSegmentKind::Recap),
        "preview" => return Some(MediaSegmentKind::Preview),
        _ => {}
    }

    None
}

/// Extracts skippable segments from chapter titles (works for Emby chapters and MKV embedded chapters).
pub fn extract_chapter_name_segments(
    chapters: &[EmbyChapter],
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    if chapters.is_empty() {
        return Vec::new();
    }

    let mut sorted: Vec<&EmbyChapter> = chapters.iter().collect();
    sorted.sort_by_key(|c| c.start_position_ticks);

    let mut out = Vec::new();
    for (idx, ch) in sorted.iter().enumerate() {
        let Some(kind) = classify_chapter_title(&ch.name) else {
            continue;
        };
        let start_s = ticks_to_seconds(ch.start_position_ticks);
        let end_s = sorted
            .get(idx + 1)
            .map(|next| ticks_to_seconds(next.start_position_ticks))
            .or(duration_seconds)
            .unwrap_or(0.0);

        if let Some(seg) = normalize_segment(
            kind,
            start_s,
            end_s,
            duration_seconds,
            MediaSegmentSource::ChapterName,
        ) {
            out.push(seg);
        }
    }

    out
}

/// Merges candidate segments keeping the highest-priority source for each `MediaSegmentKind`.
pub fn merge_segments(candidates: Vec<MediaSegment>) -> Vec<MediaSegment> {
    let mut best_by_kind: HashMap<u8, MediaSegment> = HashMap::new();
    for seg in candidates {
        let key = match seg.kind {
            MediaSegmentKind::Intro => 0,
            MediaSegmentKind::Outro => 1,
            MediaSegmentKind::Recap => 2,
            MediaSegmentKind::Preview => 3,
        };
        match best_by_kind.get(&key) {
            Some(existing) if source_priority(existing.source) >= source_priority(seg.source) => {}
            _ => {
                best_by_kind.insert(key, seg);
            }
        }
    }

    let mut merged: Vec<MediaSegment> = best_by_kind.into_values().collect();
    merged.sort_by(|a, b| {
        a.start_seconds
            .partial_cmp(&b.start_seconds)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    merged
}

pub fn find_provider_id(
    provider_ids: &HashMap<String, String>,
    aliases: &[&str],
) -> Option<String> {
    for alias in aliases {
        for (k, v) in provider_ids {
            if k.eq_ignore_ascii_case(alias) {
                let trimmed = v.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

// =============================================================================
// External Wire Deserializers (Jellyfin / IntroDB / ARM / AniSkip)
// =============================================================================

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RawJellyfinSegmentsResponse {
    #[serde(default)]
    items: Vec<RawJellyfinSegment>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RawJellyfinSegment {
    #[serde(rename = "Type", default)]
    segment_type: String,
    #[serde(default)]
    start_ticks: i64,
    #[serde(default)]
    end_ticks: i64,
}

#[derive(Debug, Deserialize)]
struct RawIntroDbInterval {
    start_sec: Option<f64>,
    end_sec: Option<f64>,
    start_ms: Option<f64>,
    end_ms: Option<f64>,
}

impl RawIntroDbInterval {
    fn bounds(&self) -> Option<(f64, f64)> {
        let start = self
            .start_sec
            .or_else(|| self.start_ms.map(|ms| ms / 1000.0))?;
        let end = self
            .end_sec
            .or_else(|| self.end_ms.map(|ms| ms / 1000.0))?;
        Some((start, end))
    }
}

#[derive(Debug, Deserialize)]
struct RawIntroDbResponse {
    intro: Option<RawIntroDbInterval>,
    recap: Option<RawIntroDbInterval>,
    outro: Option<RawIntroDbInterval>,
}

#[derive(Debug, Deserialize)]
struct RawArmEntry {
    imdb: Option<String>,
    myanimelist: Option<u64>,
    #[serde(rename = "themoviedb-season")]
    tmdb_season: Option<u32>,
    #[serde(rename = "thetvdb-season")]
    tvdb_season: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAniSkipResponse {
    #[serde(default)]
    found: bool,
    #[serde(default)]
    results: Vec<RawAniSkipItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAniSkipItem {
    skip_type: String,
    interval: RawAniSkipInterval,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAniSkipInterval {
    start_time: f64,
    end_time: f64,
}

pub fn parse_introdb_response(
    raw_json: &str,
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    let Ok(parsed) = serde_json::from_str::<RawIntroDbResponse>(raw_json) else {
        return Vec::new();
    };
    let mut out = Vec::new();

    if let Some((s, e)) = parsed.intro.and_then(|v| v.bounds()) {
        if let Some(seg) = normalize_segment(
            MediaSegmentKind::Intro,
            s,
            e,
            duration_seconds,
            MediaSegmentSource::IntroDb,
        ) {
            out.push(seg);
        }
    }
    if let Some((s, e)) = parsed.recap.and_then(|v| v.bounds()) {
        if let Some(seg) = normalize_segment(
            MediaSegmentKind::Recap,
            s,
            e,
            duration_seconds,
            MediaSegmentSource::IntroDb,
        ) {
            out.push(seg);
        }
    }
    if let Some((s, e)) = parsed.outro.and_then(|v| v.bounds()) {
        if let Some(seg) = normalize_segment(
            MediaSegmentKind::Outro,
            s,
            e,
            duration_seconds,
            MediaSegmentSource::IntroDb,
        ) {
            out.push(seg);
        }
    }

    out
}

pub fn parse_aniskip_response(
    raw_json: &str,
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    let Ok(parsed) = serde_json::from_str::<RawAniSkipResponse>(raw_json) else {
        return Vec::new();
    };
    if !parsed.found {
        return Vec::new();
    }

    let mut out = Vec::new();
    for item in parsed.results {
        let kind = match item.skip_type.to_ascii_lowercase().as_str() {
            "op" | "mixed-op" => MediaSegmentKind::Intro,
            "ed" | "mixed-ed" => MediaSegmentKind::Outro,
            "recap" => MediaSegmentKind::Recap,
            _ => continue,
        };
        if let Some(seg) = normalize_segment(
            kind,
            item.interval.start_time,
            item.interval.end_time,
            duration_seconds,
            MediaSegmentSource::AniSkip,
        ) {
            out.push(seg);
        }
    }

    out
}

fn build_online_db_client(network: &NetworkSettings) -> Option<Client> {
    // Reuse proxy settings while enforcing a tight timeout so online lookups never stall playback.
    let mut net = network.clone();
    net.ignore_ssl = false;
    let _ = build_http_client_with_network(&net);

    let mut builder = Client::builder()
        .gzip(true)
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(7))
        .user_agent("Embyv/0.2.3 (Desktop Media Client)");

    match network.proxy_mode {
        crate::config::models::NetworkProxyMode::Direct => {
            builder = builder.no_proxy();
        }
        crate::config::models::NetworkProxyMode::Manual => {
            let addr = network.proxy_address.trim();
            if addr.is_empty() || addr.eq_ignore_ascii_case("DIRECT") {
                builder = builder.no_proxy();
            } else {
                let proxy_str = if addr.contains("://") {
                    addr.to_string()
                } else {
                    format!("http://{addr}")
                };
                if let Ok(proxy) = reqwest::Proxy::all(&proxy_str) {
                    builder = builder.proxy(proxy);
                }
            }
        }
        crate::config::models::NetworkProxyMode::System => {}
    }

    builder.build().ok()
}

async fn fetch_jellyfin_segments(
    client: &Client,
    server: &EmbyServerAccount,
    device_name: &str,
    item_id: &str,
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    let path = format!("MediaSegments/{item_id}");
    let Ok(resp) = send_emby_json::<RawJellyfinSegmentsResponse>(
        client,
        server,
        device_name,
        Method::GET,
        &path,
        &[],
        None,
    )
    .await
    else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for item in resp.items {
        let kind = match item.segment_type.to_ascii_lowercase().as_str() {
            "intro" => MediaSegmentKind::Intro,
            "outro" => MediaSegmentKind::Outro,
            "recap" => MediaSegmentKind::Recap,
            "preview" => MediaSegmentKind::Preview,
            _ => continue,
        };
        let start_s = ticks_to_seconds(item.start_ticks);
        let end_s = ticks_to_seconds(item.end_ticks);
        if let Some(seg) = normalize_segment(
            kind,
            start_s,
            end_s,
            duration_seconds,
            MediaSegmentSource::JellyfinApi,
        ) {
            out.push(seg);
        }
    }

    out
}

async fn lookup_arm_ids(
    client: &Client,
    source_name: &str,
    external_id: &str,
    season: Option<u32>,
) -> (Option<String>, Option<u64>) {
    let url = format!("{ARM_API_BASE}/api/v2/{source_name}?id={external_id}");
    let Ok(resp) = client.get(&url).send().await else {
        return (None, None);
    };
    if !resp.status().is_success() {
        return (None, None);
    }
    let Ok(entries) = resp.json::<Vec<RawArmEntry>>().await else {
        return (None, None);
    };
    if entries.is_empty() {
        return (None, None);
    }

    let picked = season
        .and_then(|s| {
            entries.iter().find(|e| {
                if source_name == "themoviedb" {
                    e.tmdb_season == Some(s)
                } else if source_name == "thetvdb" {
                    e.tvdb_season == Some(s)
                } else {
                    false
                }
            })
        })
        .or_else(|| entries.first());

    let imdb = picked
        .and_then(|e| e.imdb.clone())
        .or_else(|| entries.iter().find_map(|e| e.imdb.clone()));
    let mal = picked
        .and_then(|e| e.myanimelist)
        .or_else(|| entries.iter().find_map(|e| e.myanimelist));

    (imdb, mal)
}

async fn fetch_introdb_segments(
    client: &Client,
    imdb_id: &str,
    is_movie: bool,
    season: Option<u32>,
    episode: Option<u32>,
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    let url = if is_movie {
        format!("{INTRODB_API_BASE}/segments?imdb_id={imdb_id}&is_movie=true")
    } else if let (Some(s), Some(e)) = (season, episode) {
        format!("{INTRODB_API_BASE}/segments?imdb_id={imdb_id}&season={s}&episode={e}")
    } else {
        return Vec::new();
    };

    let Ok(resp) = client.get(&url).send().await else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(text) = resp.text().await else {
        return Vec::new();
    };
    parse_introdb_response(&text, duration_seconds)
}

async fn fetch_aniskip_segments(
    client: &Client,
    mal_id: u64,
    episode: u32,
    duration_seconds: Option<f64>,
) -> Vec<MediaSegment> {
    let ep_len = duration_seconds
        .filter(|d| d.is_finite() && *d > 10.0)
        .map(|d| format!("{d:.3}"))
        .unwrap_or_else(|| "0".to_string());

    let url = format!(
        "{ANISKIP_API_BASE}/v2/skip-times/{mal_id}/{episode}?types=op&types=ed&types=recap&types=mixed-op&types=mixed-ed&episodeLength={ep_len}"
    );
    let Ok(resp) = client.get(&url).send().await else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(text) = resp.text().await else {
        return Vec::new();
    };
    parse_aniskip_response(&text, duration_seconds)
}

/// Resolves all available intro/outro/recap/preview segments for an Emby/Jellyfin item.
pub async fn resolve_media_segments_for_item(
    emby_client: &Client,
    server: &EmbyServerAccount,
    device_name: &str,
    network: &NetworkSettings,
    item: &EmbyItem,
    series_provider_ids: Option<&HashMap<String, String>>,
    duration_override: Option<f64>,
    use_online_db: bool,
) -> MediaSegmentsResult {
    let duration_seconds = duration_override
        .filter(|d| d.is_finite() && *d > 10.0)
        .or_else(|| item.run_time_ticks.map(ticks_to_seconds).filter(|d| *d > 10.0));

    let mut candidates: Vec<MediaSegment> = Vec::new();

    // 1. Emby native chapter markers (`IntroStart` / `IntroEnd` / `CreditsStart`)
    candidates.extend(extract_emby_marker_segments(&item.chapters, duration_seconds));

    // 2. Jellyfin 10.10+ native MediaSegments endpoint
    if server.protocol == ServerProtocol::Jellyfin {
        candidates.extend(
            fetch_jellyfin_segments(emby_client, server, device_name, &item.id, duration_seconds)
                .await,
        );
    }

    // 3. Chapter name heuristics (`OP`, `Opening`, `Intro`, `ED`, `Outro`, `Credits`, `片头`, `片尾`)
    candidates.extend(extract_chapter_name_segments(&item.chapters, duration_seconds));

    let has_intro = candidates.iter().any(|s| s.kind == MediaSegmentKind::Intro);
    let has_outro = candidates.iter().any(|s| s.kind == MediaSegmentKind::Outro);

    // 4 & 5. Public crowdsourced databases (IntroDB + AniSkip) when missing Intro or Outro
    if use_online_db && (!has_intro || !has_outro) {
        if let Some(online_client) = build_online_db_client(network) {
            let is_movie = item.item_type.eq_ignore_ascii_case("Movie");
            let is_episode = item.item_type.eq_ignore_ascii_case("Episode");

            let primary_ids = if is_episode {
                series_provider_ids.unwrap_or(&item.provider_ids)
            } else {
                &item.provider_ids
            };

            let mut imdb_id = find_provider_id(primary_ids, &["imdb"]);
            let tmdb_id = find_provider_id(primary_ids, &["tmdb"]);
            let tvdb_id = find_provider_id(primary_ids, &["tvdb"]);
            let mut mal_id = find_provider_id(primary_ids, &["mal", "myanimelist"])
                .and_then(|s| s.parse::<u64>().ok());

            let season = item.parent_index_number;
            let episode = item.index_number;

            // If IMDb is missing on Emby (common for anime scraped via TMDB/TVDB), ask ARM for IMDb + MAL.
            if imdb_id.is_none() || (is_episode && mal_id.is_none()) {
                if let Some(tmdb) = tmdb_id.as_deref() {
                    if imdb_id.is_none() {
                        let (arm_imdb, arm_mal) =
                            lookup_arm_ids(&online_client, "themoviedb", tmdb, season).await;
                        if imdb_id.is_none() {
                            imdb_id = arm_imdb;
                        }
                        if mal_id.is_none() {
                            mal_id = arm_mal;
                        }
                    }
                }
                if imdb_id.is_none() {
                    if let Some(tvdb) = tvdb_id.as_deref() {
                        let (arm_imdb, arm_mal) =
                            lookup_arm_ids(&online_client, "thetvdb", tvdb, season).await;
                        if imdb_id.is_none() {
                            imdb_id = arm_imdb;
                        }
                        if mal_id.is_none() {
                            mal_id = arm_mal;
                        }
                    }
                }
            }

            // 4a. IntroDB (`api.introdb.app`)
            if let Some(imdb) = imdb_id.as_deref() {
                let introdb_segs = fetch_introdb_segments(
                    &online_client,
                    imdb,
                    is_movie,
                    season,
                    episode,
                    duration_seconds,
                )
                .await;
                candidates.extend(introdb_segs);
            }

            // 4b. AniSkip (`api.aniskip.com`) — fallback for anime episodes still missing Intro or Outro
            let still_missing_intro_or_outro =
                !candidates.iter().any(|s| s.kind == MediaSegmentKind::Intro)
                    || !candidates.iter().any(|s| s.kind == MediaSegmentKind::Outro);

            if is_episode && still_missing_intro_or_outro {
                if let Some(ep_num) = episode.filter(|n| *n > 0) {
                    if mal_id.is_none() {
                        if let Some(tmdb) = tmdb_id.as_deref() {
                            let (_, arm_mal) =
                                lookup_arm_ids(&online_client, "themoviedb", tmdb, season).await;
                            mal_id = arm_mal;
                        } else if let Some(imdb) = imdb_id.as_deref() {
                            let (_, arm_mal) =
                                lookup_arm_ids(&online_client, "imdb", imdb, season).await;
                            mal_id = arm_mal;
                        }
                    }
                    if let Some(mid) = mal_id {
                        let aniskip_segs =
                            fetch_aniskip_segments(&online_client, mid, ep_num, duration_seconds)
                                .await;
                        candidates.extend(aniskip_segs);
                    }
                }
            }
        }
    }

    MediaSegmentsResult {
        item_id: item.id.clone(),
        segments: merge_segments(candidates),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::emby::seconds_to_ticks;

    fn mk_chapter(name: &str, secs: f64, marker: Option<&str>) -> EmbyChapter {
        EmbyChapter {
            start_position_ticks: seconds_to_ticks(secs),
            name: name.to_string(),
            image_tag: None,
            marker_type: marker.map(ToString::to_string),
        }
    }

    #[test]
    fn extracts_emby_native_intro_and_credits_markers() {
        let chapters = vec![
            mk_chapter("Prologue", 0.0, Some("Chapter")),
            mk_chapter("Intro", 85.0, Some("IntroStart")),
            mk_chapter("Part A", 175.0, Some("IntroEnd")),
            mk_chapter("Credits", 1340.0, Some("CreditsStart")),
        ];
        let segs = extract_emby_marker_segments(&chapters, Some(1430.0));
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0].kind, MediaSegmentKind::Intro);
        assert!((segs[0].start_seconds - 85.0).abs() < 0.01);
        assert!((segs[0].end_seconds - 175.0).abs() < 0.01);
        assert_eq!(segs[0].source, MediaSegmentSource::EmbyMarker);

        assert_eq!(segs[1].kind, MediaSegmentKind::Outro);
        assert!((segs[1].start_seconds - 1340.0).abs() < 0.01);
        assert!((segs[1].end_seconds - 1430.0).abs() < 0.01);
    }

    #[test]
    fn classifies_chinese_and_english_chapter_titles_without_false_positives() {
        assert_eq!(classify_chapter_title("OP"), Some(MediaSegmentKind::Intro));
        assert_eq!(classify_chapter_title("Opening"), Some(MediaSegmentKind::Intro));
        assert_eq!(classify_chapter_title("片头曲"), Some(MediaSegmentKind::Intro));
        assert_eq!(classify_chapter_title("ED - Theme"), Some(MediaSegmentKind::Outro));
        assert_eq!(classify_chapter_title("End Credits"), Some(MediaSegmentKind::Outro));
        assert_eq!(classify_chapter_title("片尾"), Some(MediaSegmentKind::Outro));
        assert_eq!(classify_chapter_title("前情提要"), Some(MediaSegmentKind::Recap));
        assert_eq!(classify_chapter_title("下集预告"), Some(MediaSegmentKind::Preview));

        // Generic auto-generated chapters must NOT match
        assert_eq!(classify_chapter_title("章节 1"), None);
        assert_eq!(classify_chapter_title("Chapter 2"), None);
        assert_eq!(classify_chapter_title("Opening the secret door"), None);
    }

    #[test]
    fn parses_real_introdb_payload_accurately() {
        let sample = r#"{
            "imdb_id":"tt36034547",
            "media_type":"tv",
            "is_movie":false,
            "season":1,
            "episode":7,
            "intro":{"start_sec":131.083,"end_sec":221.083,"start_ms":131083,"end_ms":221083},
            "recap":null,
            "outro":{"start_sec":1342.125,"end_sec":1432.083,"start_ms":1342125,"end_ms":1432083}
        }"#;
        let segs = parse_introdb_response(sample, Some(1432.0));
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0].kind, MediaSegmentKind::Intro);
        assert!((segs[0].start_seconds - 131.083).abs() < 0.01);
        assert!((segs[0].end_seconds - 221.083).abs() < 0.01);
        assert_eq!(segs[1].kind, MediaSegmentKind::Outro);
        assert!((segs[1].start_seconds - 1342.125).abs() < 0.01);
        assert!((segs[1].end_seconds - 1432.0).abs() < 0.01); // clamped to video duration
    }

    #[test]
    fn parses_aniskip_payload_accurately() {
        let sample = r#"{
            "found":true,
            "results":[
                {"interval":{"startTime":28.783,"endTime":118.783},"skipType":"op"},
                {"interval":{"startTime":1387.996,"endTime":1500.0},"skipType":"ed"}
            ]
        }"#;
        let segs = parse_aniskip_response(sample, Some(1500.0));
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0].kind, MediaSegmentKind::Intro);
        assert_eq!(segs[0].source, MediaSegmentSource::AniSkip);
        assert_eq!(segs[1].kind, MediaSegmentKind::Outro);
    }

    #[test]
    fn merges_segments_preferring_higher_priority_source_per_kind() {
        let merged = merge_segments(vec![
            MediaSegment {
                kind: MediaSegmentKind::Intro,
                start_seconds: 100.0,
                end_seconds: 190.0,
                source: MediaSegmentSource::IntroDb,
                label: "片头".into(),
            },
            MediaSegment {
                kind: MediaSegmentKind::Intro,
                start_seconds: 102.0,
                end_seconds: 192.0,
                source: MediaSegmentSource::EmbyMarker,
                label: "片头".into(),
            },
            MediaSegment {
                kind: MediaSegmentKind::Outro,
                start_seconds: 1300.0,
                end_seconds: 1390.0,
                source: MediaSegmentSource::IntroDb,
                label: "片尾".into(),
            },
        ]);

        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].kind, MediaSegmentKind::Intro);
        assert_eq!(merged[0].source, MediaSegmentSource::EmbyMarker);
        assert!((merged[0].start_seconds - 102.0).abs() < 0.01);
        assert_eq!(merged[1].kind, MediaSegmentKind::Outro);
        assert_eq!(merged[1].source, MediaSegmentSource::IntroDb);
    }
}
