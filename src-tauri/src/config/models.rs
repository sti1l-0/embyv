use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::{
    danmaku::models::DanmakuSettings,
    mpv::models::{Anime4kPreset, PlayerMode, VideoZoomMode},
};

pub const CONFIG_EVENT_MPV_DOWNLOAD_PROGRESS: &str = "config://mpv-download-progress";
pub const CONFIG_EVENT_SETTINGS_UPDATED: &str = "config://settings-updated";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum AppLanguage {
    #[serde(rename = "auto")]
    Auto,
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "zh-TW")]
    ZhTw,
    #[serde(rename = "en-US")]
    EnUs,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppThemeMode {
    Dark,
    Light,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LaunchPageMode {
    Home,
    Last,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DetailTitleStyle {
    LogoOnly,
    LogoAndText,
    TextOnly,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EpisodeBackdropStyle {
    SeriesFirst,
    EpisodeFirst,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChapterDisplayMode {
    Always,
    Hover,
    Hidden,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HomeHeroSource {
    Mixed,
    Latest,
    TopRated,
    Random,
    Favorites,
    Off,
}

fn default_home_hero_source() -> HomeHeroSource {
    HomeHeroSource::Mixed
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NetworkProxyMode {
    System,
    Direct,
    Manual,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum HwdecMode {
    #[serde(rename = "auto-safe")]
    AutoSafe,
    #[serde(rename = "auto")]
    Auto,
    #[serde(rename = "d3d11va")]
    D3d11va,
    #[serde(rename = "nvdec")]
    Nvdec,
    #[serde(rename = "no")]
    No,
}

impl HwdecMode {
    pub fn as_mpv_str(&self) -> &'static str {
        match self {
            HwdecMode::AutoSafe => "auto-safe",
            HwdecMode::Auto => "auto",
            HwdecMode::D3d11va => "d3d11va",
            HwdecMode::Nvdec => "nvdec",
            HwdecMode::No => "no",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum VideoOutputDriver {
    #[serde(rename = "gpu-next")]
    GpuNext,
    #[serde(rename = "gpu")]
    Gpu,
    #[serde(rename = "direct3d")]
    Direct3d,
}

impl VideoOutputDriver {
    pub fn as_mpv_str(&self) -> &'static str {
        match self {
            VideoOutputDriver::GpuNext => "gpu-next",
            VideoOutputDriver::Gpu => "gpu",
            VideoOutputDriver::Direct3d => "direct3d",
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedItemTrackPreference {
    pub media_source_id: Option<String>,
    pub audio_stream_index: Option<i32>,
    pub subtitle_stream_index: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    pub language: AppLanguage,
    pub theme_mode: AppThemeMode,
    pub launch_page: LaunchPageMode,
    pub minimize_to_tray: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySettings {
    #[serde(default = "default_home_hero_source")]
    pub home_hero_source: HomeHeroSource,
    pub hide_library_section: bool,
    pub hide_continue_watching: bool,
    pub detail_title_style: DetailTitleStyle,
    pub episode_backdrop: EpisodeBackdropStyle,
    pub show_chapters: ChapterDisplayMode,
    #[serde(default)]
    pub item_preferences: HashMap<String, SavedItemTrackPreference>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkSettings {
    pub ignore_ssl: bool,
    pub proxy_mode: NetworkProxyMode,
    pub proxy_address: String,
}

fn default_volume_max() -> u32 {
    150
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SkipSegmentMode {
    Prompt,
    Auto,
    Off,
}

fn default_skip_segment_mode() -> SkipSegmentMode {
    SkipSegmentMode::Prompt
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSettings {
    pub player_mode: PlayerMode,
    pub mpv_path: String,
    pub series_load_count: u32,
    pub hwdec: HwdecMode,
    pub video_output: VideoOutputDriver,
    pub d3d11_gpu: String,
    pub always_fullscreen: bool,
    pub hide_main_on_play: bool,
    pub seek_forward_seconds: u32,
    pub seek_backward_seconds: u32,
    pub long_press_speed: f64,
    pub watched_threshold_percent: u32,
    #[serde(default = "default_volume_max")]
    pub volume_max: u32,
    pub preferred_audio_lang: String,
    pub preferred_sub_lang: String,
    pub secondary_sub_enabled: bool,
    pub preferred_secondary_sub_lang: String,
    pub preload_next_episode: bool,
    pub max_cache_mb: u32,
    pub max_cache_seconds: u32,
    pub default_shader_preset: Anime4kPreset,
    pub default_zoom_mode: VideoZoomMode,
    #[serde(default = "default_skip_segment_mode")]
    pub skip_intro_mode: SkipSegmentMode,
    #[serde(default = "default_skip_segment_mode")]
    pub skip_outro_mode: SkipSegmentMode,
    #[serde(default = "default_true")]
    pub skip_use_online_db: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleSettings {
    pub font_family: String,
    pub font_size: u32,
    pub position: i32,
    pub secondary_position: i32,
    pub outline_size: u32,
    pub shadow_offset: u32,
    pub scale: f64,
    pub bold: bool,
    pub primary_color: String,
    pub outline_color: String,
    pub shadow_color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutSettings {
    pub play_pause: String,
    pub seek_backward: String,
    pub seek_forward: String,
    pub speed_boost: String,
    pub volume_up: String,
    pub volume_down: String,
    pub toggle_fullscreen: String,
    pub toggle_mute: String,
    pub toggle_danmaku: String,
    pub toggle_stats: String,
    pub boss_key: String,
    pub boss_key_enabled: bool,
}

impl Default for ShortcutSettings {
    fn default() -> Self {
        Self {
            play_pause: "Space".to_string(),
            seek_backward: "ArrowLeft".to_string(),
            seek_forward: "ArrowRight".to_string(),
            speed_boost: "ArrowRight".to_string(),
            volume_up: "ArrowUp".to_string(),
            volume_down: "ArrowDown".to_string(),
            toggle_fullscreen: "KeyF".to_string(),
            toggle_mute: "KeyM".to_string(),
            toggle_danmaku: "KeyD".to_string(),
            toggle_stats: "KeyI".to_string(),
            boss_key: "Ctrl+Alt+H".to_string(),
            boss_key_enabled: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub general: GeneralSettings,
    pub library: LibrarySettings,
    pub network: NetworkSettings,
    pub player: PlayerSettings,
    pub subtitle: SubtitleSettings,
    #[serde(default)]
    pub danmaku: DanmakuSettings,
    #[serde(default)]
    pub shortcuts: ShortcutSettings,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            general: GeneralSettings {
                language: AppLanguage::Auto,
                theme_mode: AppThemeMode::Dark,
                launch_page: LaunchPageMode::Home,
                minimize_to_tray: false,
            },
            library: LibrarySettings {
                home_hero_source: HomeHeroSource::Mixed,
                hide_library_section: false,
                hide_continue_watching: false,
                detail_title_style: DetailTitleStyle::LogoOnly,
                episode_backdrop: EpisodeBackdropStyle::SeriesFirst,
                show_chapters: ChapterDisplayMode::Always,
                item_preferences: HashMap::new(),
            },
            network: NetworkSettings {
                ignore_ssl: true,
                proxy_mode: NetworkProxyMode::System,
                proxy_address: "DIRECT".to_string(),
            },
            player: PlayerSettings {
                player_mode: PlayerMode::EmbeddedOsd,
                mpv_path: String::new(),
                series_load_count: 5,
                hwdec: HwdecMode::AutoSafe,
                video_output: VideoOutputDriver::GpuNext,
                d3d11_gpu: "auto".to_string(),
                always_fullscreen: false,
                hide_main_on_play: false,
                seek_forward_seconds: 10,
                seek_backward_seconds: 10,
                long_press_speed: 2.5,
                watched_threshold_percent: 80,
                volume_max: 150,
                preferred_audio_lang: "default".to_string(),
                preferred_sub_lang: "default".to_string(),
                secondary_sub_enabled: false,
                preferred_secondary_sub_lang: "off".to_string(),
                preload_next_episode: true,
                max_cache_mb: 300,
                max_cache_seconds: 300,
                default_shader_preset: Anime4kPreset::Off,
                default_zoom_mode: VideoZoomMode::Fit,
                skip_intro_mode: SkipSegmentMode::Prompt,
                skip_outro_mode: SkipSegmentMode::Prompt,
                skip_use_online_db: true,
            },
            subtitle: SubtitleSettings {
                font_family: "Microsoft YaHei UI".to_string(),
                font_size: 55,
                position: 100,
                secondary_position: 0,
                outline_size: 3,
                shadow_offset: 0,
                scale: 1.0,
                bold: false,
                primary_color: "#FFFFFFFF".to_string(),
                outline_color: "#FF000000".to_string(),
                shadow_color: "#00000000".to_string(),
            },
            danmaku: DanmakuSettings::default(),
            shortcuts: ShortcutSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvDetectionResult {
    pub found: bool,
    pub resolved_path: Option<String>,
    pub version: Option<String>,
    pub candidates: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPathsInfo {
    pub app_data_dir: String,
    pub portable_config_dir: String,
    pub logs_dir: String,
    pub cache_dir: String,
    pub settings_file: String,
    pub servers_file: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MpvDownloadStage {
    FetchingRelease,
    Downloading,
    Extracting,
    Done,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvDownloadProgressPayload {
    pub stage: MpvDownloadStage,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<f64>,
    pub message: String,
    pub resolved_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableStatus {
    pub is_portable_mode: bool,
    pub can_write_exe_dir: bool,
    pub app_exe_dir: String,
    pub data_root_dir: String,
    pub marker_file_path: String,
}
