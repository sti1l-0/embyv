use serde_json::Value;
use tauri::{AppHandle, State};

use crate::{
    error::AppResult,
    mpv::models::{
        Anime4kPreset, MpvPlayRequest, MpvPlayerState, MpvSessionInfo, MpvStatsSnapshot,
        SubtitleRuntimeOverrides, TrackSelection, VideoZoomMode,
    },
    state::AppState,
};

#[tauri::command]
pub async fn mpv_play(
    app: AppHandle,
    state: State<'_, AppState>,
    request: MpvPlayRequest,
) -> AppResult<MpvSessionInfo> {
    state.mpv.start_playback(&app, &state, request).await
}

#[tauri::command]
pub async fn mpv_stop(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    state.mpv.stop_active(&app, &state).await
}

#[tauri::command]
pub async fn mpv_set_pause(
    app: AppHandle,
    state: State<'_, AppState>,
    paused: bool,
) -> AppResult<()> {
    state.mpv.set_pause(&app, paused).await
}

#[tauri::command]
pub async fn mpv_toggle_pause(app: AppHandle, state: State<'_, AppState>) -> AppResult<bool> {
    state.mpv.toggle_pause(&app).await
}

#[tauri::command]
pub async fn mpv_seek(
    app: AppHandle,
    state: State<'_, AppState>,
    seconds: f64,
    relative: Option<bool>,
) -> AppResult<()> {
    state.mpv.seek(&app, seconds, relative.unwrap_or(false)).await
}

#[tauri::command]
pub async fn mpv_set_volume(
    app: AppHandle,
    state: State<'_, AppState>,
    volume: f64,
    muted: Option<bool>,
) -> AppResult<()> {
    let max_vol = state.config.get_settings().await.player.volume_max as f64;
    state.mpv.set_volume(&app, volume, muted, max_vol).await
}

#[tauri::command]
pub async fn mpv_set_speed(
    app: AppHandle,
    state: State<'_, AppState>,
    speed: f64,
) -> AppResult<()> {
    state.mpv.set_speed(&app, speed).await
}

#[tauri::command]
pub async fn mpv_set_tracks(
    app: AppHandle,
    state: State<'_, AppState>,
    audio: Option<TrackSelection>,
    subtitle: Option<TrackSelection>,
    secondary_subtitle: Option<TrackSelection>,
) -> AppResult<()> {
    state
        .mpv
        .set_tracks(&app, audio, subtitle, secondary_subtitle)
        .await
}

#[tauri::command]
pub async fn mpv_set_zoom_mode(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: VideoZoomMode,
) -> AppResult<()> {
    state.mpv.set_zoom_mode(&app, mode).await
}

#[tauri::command]
pub async fn mpv_set_shader_preset(
    app: AppHandle,
    state: State<'_, AppState>,
    preset: Anime4kPreset,
) -> AppResult<()> {
    // Persist chosen Anime4K preset across episodes, restarts, and `external_mpv` launches
    let mut settings = state.config.get_settings().await;
    if settings.player.default_shader_preset != preset {
        settings.player.default_shader_preset = preset;
        let _ = state.config.save_settings(settings).await;
    }

    if state.mpv.has_active_session().await {
        state
            .mpv
            .set_shader_preset(&app, &state.config.portable_config_dir, preset)
            .await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn mpv_set_subtitle_style(
    state: State<'_, AppState>,
    overrides: SubtitleRuntimeOverrides,
) -> AppResult<()> {
    state.mpv.set_subtitle_style(overrides).await
}

#[tauri::command]
pub async fn mpv_toggle_fullscreen(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<bool> {
    state.mpv.toggle_fullscreen(&app).await
}

#[tauri::command]
pub async fn mpv_focus_osd(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    state.mpv.focus_osd(&app).await
}

#[tauri::command]
pub fn mpv_begin_window_drag(app: AppHandle) {
    crate::mpv::win32::start_osd_custom_drag(app);
}

#[tauri::command]
pub async fn mpv_get_state(state: State<'_, AppState>) -> AppResult<Option<MpvPlayerState>> {
    Ok(state.mpv.snapshot().await)
}

#[tauri::command]
pub async fn mpv_get_stats(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Option<MpvStatsSnapshot>> {
    state.mpv.query_fresh_stats(&app).await
}

#[tauri::command]
pub async fn mpv_command(state: State<'_, AppState>, args: Vec<Value>) -> AppResult<Value> {
    state.mpv.raw_command(args).await
}
