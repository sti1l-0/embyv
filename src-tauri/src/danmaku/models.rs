use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DanmakuMode {
    Scroll,
    Top,
    Bottom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuComment {
    pub time_seconds: f64,
    pub mode: DanmakuMode,
    pub color_hex: String,
    pub text: String,
    pub font_size: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuMatchCandidate {
    pub episode_id: i64,
    pub anime_id: Option<i64>,
    pub anime_title: String,
    pub episode_title: String,
    #[serde(default = "default_provider")]
    pub provider: String,
    pub confidence: Option<f64>,
}

fn default_provider() -> String {
    "bilibili_pgc".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuAutoMatchRequest {
    pub file_name: String,
    pub file_size_bytes: Option<u64>,
    pub duration_seconds: Option<f64>,
    pub series_name: Option<String>,
    pub season_number: Option<u32>,
    pub episode_number: Option<u32>,
    pub title: Option<String>,
    pub generate_ass_for_mpv: Option<bool>,
    pub video_width: Option<u32>,
    pub video_height: Option<u32>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DanmakuSourceKind {
    Bilibili,
    Dandanplay,
    LocalXml,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuLoadResult {
    pub matched: bool,
    pub source: DanmakuSourceKind,
    pub episode_id: Option<i64>,
    pub anime_title: Option<String>,
    pub episode_title: Option<String>,
    #[serde(default)]
    pub comments: Vec<DanmakuComment>,
    pub ass_file_path: Option<String>,
    #[serde(default)]
    pub candidates: Vec<DanmakuMatchCandidate>,
    #[serde(default)]
    pub status_message: Option<String>,
}

impl DanmakuLoadResult {
    pub fn empty(status_message: Option<String>) -> Self {
        Self {
            matched: false,
            source: DanmakuSourceKind::None,
            episode_id: None,
            anime_title: None,
            episode_title: None,
            comments: Vec::new(),
            ass_file_path: None,
            candidates: Vec::new(),
            status_message,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuRenderAssRequest {
    #[serde(default)]
    pub comments: Vec<DanmakuComment>,
    pub video_width: Option<u32>,
    pub video_height: Option<u32>,
    pub output_tag: Option<String>,
}

fn default_font_weight() -> u32 {
    600
}

fn default_outline_style() -> String {
    "stroke".to_string()
}

fn default_display_area() -> f64 {
    1.0
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuSettings {
    pub enabled: bool,
    pub font_family: String,
    pub font_size: u32,
    #[serde(default = "default_font_weight")]
    pub font_weight: u32,
    #[serde(default = "default_outline_style")]
    pub outline_style: String,
    pub delay_seconds: f64,
    pub rows_scroll: u32,
    pub rows_top: u32,
    pub rows_bottom: u32,
    #[serde(default = "default_display_area")]
    pub display_area: f64,
    #[serde(default = "default_true")]
    pub prevent_subtitle_overlap: bool,
    #[serde(default)]
    pub max_on_screen: u32,
    #[serde(default)]
    pub merge_duplicates: bool,
    #[serde(default)]
    pub block_scroll: bool,
    #[serde(default)]
    pub block_top: bool,
    #[serde(default)]
    pub block_bottom: bool,
    #[serde(default)]
    pub block_color: bool,
    #[serde(default)]
    pub blocked_keywords: Vec<String>,
    pub scale: f64,
    pub gap: u32,
    pub opacity: u32,
    pub speed: f64,
    pub follow_playback_speed: bool,
    pub api_base_url: String,
    #[serde(default)]
    pub dandan_app_id: String,
    #[serde(default)]
    pub dandan_app_secret: String,
}

impl Default for DanmakuSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            font_family: "Microsoft YaHei UI".to_string(),
            font_size: 28,
            font_weight: 600,
            outline_style: "stroke".to_string(),
            delay_seconds: 0.0,
            rows_scroll: 5,
            rows_top: 3,
            rows_bottom: 3,
            display_area: 1.0,
            prevent_subtitle_overlap: true,
            max_on_screen: 0,
            merge_duplicates: false,
            block_scroll: false,
            block_top: false,
            block_bottom: false,
            block_color: false,
            blocked_keywords: Vec::new(),
            scale: 1.0,
            gap: 4,
            opacity: 100,
            speed: 1.0,
            follow_playback_speed: false,
            api_base_url: "https://api.dandanplay.net".to_string(),
            dandan_app_id: String::new(),
            dandan_app_secret: String::new(),
        }
    }
}
