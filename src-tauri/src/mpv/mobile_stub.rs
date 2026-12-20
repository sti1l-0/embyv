//! Mobile stub for `crate::mpv` so Android and iOS builds compile cleanly without
//! desktop `mpv` child-process or Win32 window-embedding dependencies.

pub mod commands;
pub mod models;

use std::path::Path;

use serde_json::Value;
use tauri::AppHandle;

use crate::{
    error::{AppError, AppResult},
    mpv::models::{
        Anime4kPreset, MpvPlayRequest, MpvPlayerState, MpvSessionInfo, MpvStatsSnapshot,
        SubtitleRuntimeOverrides, TrackSelection, VideoZoomMode,
    },
    state::AppState,
};

pub mod portable {
    use std::path::Path;

    use crate::error::AppResult;

    pub fn ensure_portable_config_seeded(_dir: &Path) -> AppResult<()> {
        Ok(())
    }
}

pub mod win32 {
    use tauri::AppHandle;

    pub fn start_osd_custom_drag(_app: AppHandle) {}
}

#[derive(Default)]
pub struct MpvState;

impl MpvState {
    pub fn new() -> Self {
        Self
    }

    pub async fn start_playback(
        &self,
        _app: &AppHandle,
        _state: &AppState,
        _request: MpvPlayRequest,
    ) -> AppResult<MpvSessionInfo> {
        Err(AppError::Internal(
            "移动端测试构建暂未启用内置 mpv 播放内核".to_string(),
        ))
    }

    pub async fn stop_active(&self, _app: &AppHandle, _state: &AppState) -> AppResult<()> {
        Ok(())
    }

    pub async fn set_pause(&self, _app: &AppHandle, _paused: bool) -> AppResult<()> {
        Ok(())
    }

    pub async fn toggle_pause(&self, _app: &AppHandle) -> AppResult<bool> {
        Ok(false)
    }

    pub async fn seek(&self, _app: &AppHandle, _seconds: f64, _relative: bool) -> AppResult<()> {
        Ok(())
    }

    pub async fn set_volume(
        &self,
        _app: &AppHandle,
        _volume: f64,
        _muted: Option<bool>,
        _max_vol: f64,
    ) -> AppResult<()> {
        Ok(())
    }

    pub async fn set_volume_max(&self, _app: &AppHandle, _volume_max: u32) {}

    pub async fn set_speed(&self, _app: &AppHandle, _speed: f64) -> AppResult<()> {
        Ok(())
    }

    pub async fn set_tracks(
        &self,
        _app: &AppHandle,
        _audio: Option<TrackSelection>,
        _subtitle: Option<TrackSelection>,
        _secondary_subtitle: Option<TrackSelection>,
    ) -> AppResult<()> {
        Ok(())
    }

    pub async fn set_zoom_mode(&self, _app: &AppHandle, _mode: VideoZoomMode) -> AppResult<()> {
        Ok(())
    }

    pub async fn has_active_session(&self) -> bool {
        false
    }

    pub async fn set_shader_preset(
        &self,
        _app: &AppHandle,
        _portable_config_dir: &Path,
        _preset: Anime4kPreset,
    ) -> AppResult<()> {
        Ok(())
    }

    pub async fn set_subtitle_style(&self, _overrides: SubtitleRuntimeOverrides) -> AppResult<()> {
        Ok(())
    }

    pub async fn toggle_fullscreen(&self, _app: &AppHandle) -> AppResult<bool> {
        Ok(false)
    }

    pub async fn focus_osd(&self, _app: &AppHandle) -> AppResult<()> {
        Ok(())
    }

    pub async fn snapshot(&self) -> Option<MpvPlayerState> {
        None
    }

    pub async fn query_fresh_stats(&self, _app: &AppHandle) -> AppResult<Option<MpvStatsSnapshot>> {
        Ok(None)
    }

    pub async fn raw_command(&self, _args: Vec<Value>) -> AppResult<Value> {
        Ok(Value::Null)
    }
}
