use std::collections::HashMap;

use serde::{Deserialize, Serialize};

pub const EMBY_TICKS_PER_SECOND: i64 = 10_000_000;
pub const EMBY_TICKS_PER_SECOND_F64: f64 = 10_000_000.0;

#[inline]
pub fn seconds_to_ticks(secs: f64) -> i64 {
    if !secs.is_finite() || secs <= 0.0 {
        0
    } else {
        (secs * EMBY_TICKS_PER_SECOND_F64).round() as i64
    }
}

#[inline]
pub fn ticks_to_seconds(ticks: i64) -> f64 {
    if ticks <= 0 {
        0.0
    } else {
        (ticks as f64) / EMBY_TICKS_PER_SECOND_F64
    }
}

/// Maps an Emby global FFmpeg `audioStreamIndex` (`MediaStream.Index`) to a 1-based mpv `aid`.
/// Returns `None` when `audio_stream_index` is `None` (off / auto handled by caller) or not found.
pub fn map_emby_audio_to_mpv_aid(
    streams: &[EmbyMediaStream],
    audio_stream_index: Option<i32>,
) -> Option<i32> {
    let target_idx = audio_stream_index?;
    if target_idx < 0 {
        return None;
    }
    streams
        .iter()
        .filter(|s| s.stream_type.eq_ignore_ascii_case("Audio"))
        .position(|s| s.index == target_idx)
        .map(|pos| (pos + 1) as i32)
}

/// Maps an Emby global FFmpeg `subtitleStreamIndex` (`MediaStream.Index`) to a 1-based mpv `sid`.
/// Embedded subtitle streams occupy `1..=K` in stream order; external subtitles passed via
/// `--sub-files` follow immediately as `(K + 1)..=(K + M)` in `external_subs` order.
pub fn map_emby_sub_to_mpv_sid(
    streams: &[EmbyMediaStream],
    external_subs: &[ExternalSubtitleTrack],
    subtitle_stream_index: Option<i32>,
) -> Option<i32> {
    let target_idx = subtitle_stream_index?;
    if target_idx < 0 {
        return None;
    }

    let embedded_subs: Vec<&EmbyMediaStream> = streams
        .iter()
        .filter(|s| s.stream_type.eq_ignore_ascii_case("Subtitle") && !s.is_external)
        .collect();

    if let Some(pos) = embedded_subs.iter().position(|s| s.index == target_idx) {
        return Some((pos + 1) as i32);
    }

    if let Some(ext_pos) = external_subs
        .iter()
        .position(|ext| ext.stream_index == target_idx)
    {
        return Some((embedded_subs.len() + ext_pos + 1) as i32);
    }

    None
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ServerProtocol {
    Emby,
    Jellyfin,
    Fnos,
}

impl Default for ServerProtocol {
    fn default() -> Self {
        Self::Emby
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicServerInfo {
    pub id: String,
    pub server_name: String,
    pub version: String,
    pub local_address: Option<String>,
    pub operating_system: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyLoginRequest {
    pub protocol: ServerProtocol,
    pub display_name: Option<String>,
    pub host: String,
    pub port: Option<u16>,
    pub base_path: Option<String>,
    pub use_https: Option<bool>,
    pub username: String,
    pub password: Option<String>,
    pub ignore_ssl: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyServerAccount {
    pub id: String,
    pub server_system_id: String,
    pub protocol: ServerProtocol,
    pub display_name: String,
    pub server_url: String,
    pub username: String,
    pub user_id: String,
    pub access_token: String,
    pub device_id: String,
    pub primary_image_tag: Option<String>,
    pub last_connected_at: Option<String>,
    pub last_watched_at: Option<String>,
    pub is_private: bool,
    pub online: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServersSnapshot {
    pub active_server_id: Option<String>,
    pub servers: Vec<EmbyServerAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EmbyPosterPreview {
    pub item_id: String,
    pub image_tag: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyLibraryView {
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub collection_type: String,
    pub primary_image_tag: Option<String>,
    pub backdrop_image_tag: Option<String>,
    pub child_count: Option<u32>,
    #[serde(default)]
    pub preview_posters: Vec<EmbyPosterPreview>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyUserData {
    pub playback_position_ticks: i64,
    pub play_count: u32,
    pub is_favorite: bool,
    pub played: bool,
    pub played_percentage: Option<f64>,
    pub unplayed_item_count: Option<u32>,
    pub last_played_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyChapter {
    pub start_position_ticks: i64,
    pub name: String,
    pub image_tag: Option<String>,
    pub marker_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyMediaStream {
    pub index: i32,
    #[serde(rename = "type")]
    pub stream_type: String,
    pub codec: Option<String>,
    pub profile: Option<String>,
    pub language: Option<String>,
    pub display_language: Option<String>,
    pub display_title: Option<String>,
    pub title: Option<String>,
    pub is_default: bool,
    pub is_forced: bool,
    pub is_external: bool,
    pub delivery_url: Option<String>,

    // Video metadata
    pub bit_rate: Option<u64>,
    pub video_range: Option<String>,
    pub bit_depth: Option<u32>,
    pub pixel_format: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub aspect_ratio: Option<String>,
    pub average_frame_rate: Option<f64>,
    pub real_frame_rate: Option<f64>,
    pub color_space: Option<String>,
    pub color_transfer: Option<String>,
    pub color_primaries: Option<String>,

    // Audio metadata
    pub channels: Option<u32>,
    pub channel_layout: Option<String>,
    pub sample_rate: Option<u32>,

    // Subtitle metadata
    pub is_text_subtitle_stream: Option<bool>,
    pub supports_external_stream: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyMediaSource {
    pub id: String,
    pub name: String,
    pub path: Option<String>,
    pub protocol: Option<String>,
    pub container: Option<String>,
    pub size: Option<u64>,
    pub bitrate: Option<u64>,
    pub run_time_ticks: Option<i64>,
    pub supports_direct_play: bool,
    pub supports_direct_stream: bool,
    pub supports_transcoding: bool,
    pub direct_stream_url: Option<String>,
    pub transcoding_url: Option<String>,
    pub default_audio_stream_index: Option<i32>,
    pub default_subtitle_stream_index: Option<i32>,
    #[serde(default)]
    pub media_streams: Vec<EmbyMediaStream>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyPersonRole {
    pub id: String,
    pub name: String,
    pub role: Option<String>,
    #[serde(rename = "type")]
    pub person_type: Option<String>,
    pub primary_image_tag: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyImageTags {
    pub primary: Option<String>,
    pub logo: Option<String>,
    pub thumb: Option<String>,
    pub banner: Option<String>,
    pub art: Option<String>,
    pub disc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyExternalUrl {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyItem {
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub original_title: Option<String>,
    pub sort_name: Option<String>,
    #[serde(rename = "type")]
    pub item_type: String,
    pub parent_id: Option<String>,
    pub series_id: Option<String>,
    pub series_name: Option<String>,
    pub season_id: Option<String>,
    pub season_name: Option<String>,
    pub index_number: Option<u32>,
    pub parent_index_number: Option<u32>,
    pub production_year: Option<u32>,
    pub end_date: Option<String>,
    pub premiere_date: Option<String>,
    pub community_rating: Option<f64>,
    pub critic_rating: Option<f64>,
    pub official_rating: Option<String>,
    pub overview: Option<String>,
    #[serde(default)]
    pub taglines: Vec<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub studios: Vec<String>,
    pub run_time_ticks: Option<i64>,
    pub size: Option<u64>,
    pub bitrate: Option<u64>,
    pub container: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub child_count: Option<u32>,
    pub recursive_item_count: Option<u32>,
    #[serde(default)]
    pub image_tags: EmbyImageTags,
    #[serde(default)]
    pub backdrop_image_tags: Vec<String>,
    pub parent_backdrop_item_id: Option<String>,
    pub parent_backdrop_image_tags: Option<Vec<String>>,
    pub parent_logo_item_id: Option<String>,
    pub parent_logo_image_tag: Option<String>,
    pub series_primary_image_tag: Option<String>,
    #[serde(default)]
    pub user_data: EmbyUserData,
    #[serde(default)]
    pub media_sources: Vec<EmbyMediaSource>,
    #[serde(default)]
    pub people: Vec<EmbyPersonRole>,
    #[serde(default)]
    pub chapters: Vec<EmbyChapter>,
    #[serde(default)]
    pub provider_ids: HashMap<String, String>,
    #[serde(default)]
    pub external_urls: Vec<EmbyExternalUrl>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyItemsQuery {
    pub parent_id: Option<String>,
    pub include_item_types: Option<Vec<String>>,
    pub sort_by: Option<String>,
    pub sort_order: Option<String>,
    pub start_index: Option<u32>,
    pub limit: Option<u32>,
    pub recursive: Option<bool>,
    pub search_term: Option<String>,
    pub is_favorite: Option<bool>,
    pub is_played: Option<bool>,
    pub is_resumable: Option<bool>,
    pub genres: Option<Vec<String>>,
    pub tags: Option<Vec<String>>,
    pub years: Option<Vec<u32>>,
    pub studios: Option<Vec<String>>,
    pub official_ratings: Option<Vec<String>>,
    pub person_ids: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyItemsResult {
    pub items: Vec<EmbyItem>,
    pub total_record_count: u32,
    pub start_index: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbySearchQuery {
    pub keyword: String,
    pub include_item_types: Option<Vec<String>>,
    pub parent_id: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbyFilterTag {
    pub id: String,
    pub name: String,
    pub item_count: Option<u32>,
    pub preview_posters: Option<Vec<EmbyPosterPreview>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackInfoRequest {
    pub item_id: String,
    pub media_source_id: Option<String>,
    pub audio_stream_index: Option<i32>,
    pub subtitle_stream_index: Option<i32>,
    pub start_time_ticks: Option<i64>,
    pub max_streaming_bitrate: Option<u64>,
    pub force_direct_play: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSubtitleTrack {
    pub stream_index: i32,
    pub title: String,
    pub language: Option<String>,
    pub codec: Option<String>,
    pub url: String,
    pub is_forced: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedPlaybackSource {
    pub item_id: String,
    pub play_session_id: String,
    pub media_source: EmbyMediaSource,
    pub stream_url: String,
    pub delivery_method: String,
    pub request_headers: HashMap<String, String>,
    pub external_subtitles: Vec<ExternalSubtitleTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackProgressPayload {
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub position_ticks: i64,
    pub is_paused: bool,
    pub is_muted: bool,
    pub volume_level: Option<u32>,
    pub audio_stream_index: Option<i32>,
    pub subtitle_stream_index: Option<i32>,
    pub play_method: Option<String>,
    pub event_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStoppedPayload {
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub position_ticks: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TrickplayPreviewKind {
    Sprite,
    Image,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrickplayPreviewResult {
    pub kind: TrickplayPreviewKind,
    pub image_url: Option<String>,
    pub data_uri: Option<String>,
    pub sprite_x: Option<u32>,
    pub sprite_y: Option<u32>,
    pub sprite_width: Option<u32>,
    pub sprite_height: Option<u32>,
    pub chapter_name: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MediaSegmentKind {
    Intro,
    Outro,
    Recap,
    Preview,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MediaSegmentSource {
    EmbyMarker,
    JellyfinApi,
    ChapterName,
    IntroDb,
    AniSkip,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSegment {
    pub kind: MediaSegmentKind,
    pub start_seconds: f64,
    pub end_seconds: f64,
    pub source: MediaSegmentSource,
    pub label: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSegmentsResult {
    pub item_id: String,
    pub segments: Vec<MediaSegment>,
}
