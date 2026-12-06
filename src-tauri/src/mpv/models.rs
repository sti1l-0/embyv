use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::emby::models::ExternalSubtitleTrack;

pub const MPV_EVENT_SESSION_STARTED: &str = "mpv://session-started";
pub const MPV_EVENT_STATE_CHANGED: &str = "mpv://state-changed";
pub const MPV_EVENT_TRACKS_CHANGED: &str = "mpv://tracks-changed";
pub const MPV_EVENT_STATS_UPDATED: &str = "mpv://stats-updated";
pub const MPV_EVENT_EPISODE_CHANGED: &str = "mpv://episode-changed";
pub const MPV_EVENT_EPISODE_ENDED: &str = "mpv://episode-ended";
pub const MPV_EVENT_ERROR: &str = "mpv://error";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum PlayerMode {
    #[default]
    EmbeddedOsd,
}

impl Serialize for PlayerMode {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str("embedded_osd")
    }
}

impl<'de> Deserialize<'de> for PlayerMode {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        // Gracefully upgrades any legacy `"external_mpv"` string in `settings.json` to `EmbeddedOsd`
        let _ = Option::<String>::deserialize(deserializer)?;
        Ok(PlayerMode::EmbeddedOsd)
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum VideoZoomMode {
    Fit,
    Stretch,
    Crop,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Anime4kPreset {
    Off,
    HqA,
    HqB,
    HqC,
    HqAa,
    HqBb,
    HqCa,
    FastA,
    FastB,
    FastC,
    FastAa,
    FastBb,
    FastCa,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum TrackSelection {
    Off,
    Auto,
    Id { id: i32 },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvPlaylistEntry {
    pub item_id: String,
    pub media_source_id: Option<String>,
    pub title: String,
    pub sub_title: Option<String>,
    pub year: Option<u32>,
    pub logo_url: Option<String>,
    pub start_position_ticks: Option<i64>,
    pub duration_ticks: Option<i64>,
    pub audio_stream_index: Option<i32>,
    pub subtitle_stream_index: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvPlayRequest {
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: Option<String>,
    pub stream_url: Option<String>,
    pub title: String,
    pub sub_title: Option<String>,
    pub year: Option<u32>,
    pub logo_url: Option<String>,
    pub backdrop_url: Option<String>,
    pub start_position_ticks: Option<i64>,
    pub duration_ticks: Option<i64>,
    pub audio_stream_index: Option<i32>,
    pub subtitle_stream_index: Option<i32>,
    pub secondary_subtitle_stream_index: Option<i32>,
    #[serde(default)]
    pub external_subtitles: Vec<ExternalSubtitleTrack>,
    #[serde(default)]
    pub request_headers: HashMap<String, String>,
    pub player_mode_override: Option<PlayerMode>,
    pub series_id: Option<String>,
    pub season_id: Option<String>,
    pub next_episode_item_id: Option<String>,
    #[serde(default)]
    pub playlist_queue: Vec<MpvPlaylistEntry>,
    pub initial_playlist_index: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvSessionInfo {
    pub session_id: String,
    pub player_mode: PlayerMode,
    pub ipc_pipe_name: String,
    pub portable_config_dir: String,
    pub mpv_executable: String,
    pub pid: Option<u32>,
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub title: String,
    pub sub_title: Option<String>,
    pub year: Option<u32>,
    pub logo_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvTrackItem {
    pub id: i32,
    pub track_type: String,
    pub title: Option<String>,
    pub lang: Option<String>,
    pub codec: Option<String>,
    pub selected: bool,
    pub is_default: bool,
    pub is_external: bool,
    pub ff_index: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvChapterItem {
    pub title: String,
    pub time_seconds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvPlayerState {
    pub session_id: String,
    pub player_mode: PlayerMode,
    pub item_id: String,
    pub title: String,
    pub sub_title: Option<String>,
    pub year: Option<u32>,
    pub logo_url: Option<String>,
    pub paused: bool,
    pub buffering: bool,
    pub muted: bool,
    pub fullscreen: bool,
    pub volume: f64,
    pub speed: f64,
    pub position_seconds: f64,
    pub duration_seconds: f64,
    pub buffered_seconds: f64,
    pub video_bitrate: u64,
    pub audio_bitrate: u64,
    pub aid: Option<i32>,
    pub sid: Option<i32>,
    pub secondary_sid: Option<i32>,
    pub zoom_mode: VideoZoomMode,
    pub shader_preset: Anime4kPreset,
    #[serde(default)]
    pub tracks: Vec<MpvTrackItem>,
    #[serde(default)]
    pub chapters: Vec<MpvChapterItem>,
    #[serde(default)]
    pub playlist_pos: Option<u32>,
    #[serde(default)]
    pub playlist_count: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleRuntimeOverrides {
    pub font_family: Option<String>,
    pub delay_seconds: Option<f64>,
    pub secondary_delay_seconds: Option<f64>,
    pub font_size: Option<u32>,
    pub position: Option<i32>,
    pub secondary_position: Option<i32>,
    pub outline_size: Option<u32>,
    pub scale: Option<f64>,
    pub ass_override_strip: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvStatsSnapshot {
    pub file_name: String,
    pub device_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub file_size: Option<u64>,
    pub container_format: Option<String>,
    pub protocol: Option<String>,
    pub total_cache_bytes: u64,
    pub cache_duration_seconds: f64,
    pub video_output_driver: String,
    pub gpu_api_context: String,
    pub av_sync_diff: f64,
    pub display_fps: f64,
    pub dropped_frames: u64,
    pub decoder_dropped_frames: u64,
    pub output_width: u32,
    pub output_height: u32,
    pub pixel_format: String,
    pub color_levels: String,
    pub colormatrix: String,
    pub primaries: String,
    pub gamma_transfer: String,
    pub hwdec_current: String,
    pub video_codec: String,
    pub video_fps: f64,
    pub video_width: u32,
    pub video_height: u32,
    pub video_bitrate: u64,
    pub audio_codec: String,
    pub audio_output_driver: String,
    pub audio_device: String,
    pub ao_volume: f64,
    pub audio_channels: String,
    pub audio_format: String,
    pub audio_sample_rate: u32,
    pub audio_bitrate: u64,
    #[serde(default)]
    pub active_shaders: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MpvEndReason {
    Eof,
    Stop,
    Quit,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvEndedPayload {
    pub session_id: String,
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub reason: MpvEndReason,
    pub position_ticks: i64,
    pub duration_ticks: i64,
    pub completed_watched_threshold: bool,
    pub next_episode_item_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvEpisodeChangedPayload {
    pub session_id: String,
    pub playlist_pos: u32,
    pub playlist_count: u32,
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub title: String,
    pub sub_title: Option<String>,
    pub year: Option<u32>,
    pub logo_url: Option<String>,
    pub duration_ticks: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvErrorPayload {
    pub session_id: Option<String>,
    pub code: String,
    pub message: String,
    pub raw_output: Option<String>,
}
