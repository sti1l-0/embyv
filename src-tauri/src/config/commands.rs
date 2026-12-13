use tauri::{AppHandle, Emitter, State};

use crate::{
    config::models::{
        AppPathsInfo, AppSettings, MpvDetectionResult, PortableStatus,
        CONFIG_EVENT_SETTINGS_UPDATED,
    },
    error::AppResult,
    state::AppState,
};

#[tauri::command]
pub async fn config_get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    Ok(state.config.get_settings().await)
}

#[tauri::command]
pub async fn config_save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> AppResult<AppSettings> {
    let saved = state.config.save_settings(settings).await?;
    state.mpv.set_volume_max(&app, saved.player.volume_max).await;
    let _ = state
        .system
        .update_boss_key(
            &app,
            saved.shortcuts.boss_key.clone(),
            saved.shortcuts.boss_key_enabled,
        )
        .await;
    let _ = app.emit(CONFIG_EVENT_SETTINGS_UPDATED, &saved);
    Ok(saved)
}

#[tauri::command]
pub async fn config_reset_settings(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<AppSettings> {
    let reset = state.config.reset_settings().await?;
    state.mpv.set_volume_max(&app, reset.player.volume_max).await;
    let _ = state
        .system
        .update_boss_key(
            &app,
            reset.shortcuts.boss_key.clone(),
            reset.shortcuts.boss_key_enabled,
        )
        .await;
    let _ = app.emit(CONFIG_EVENT_SETTINGS_UPDATED, &reset);
    Ok(reset)
}

#[tauri::command]
pub async fn config_detect_mpv(
    state: State<'_, AppState>,
    custom_path: Option<String>,
) -> AppResult<MpvDetectionResult> {
    Ok(state.config.detect_mpv(custom_path).await)
}

#[tauri::command]
pub async fn config_get_paths(state: State<'_, AppState>) -> AppResult<AppPathsInfo> {
    Ok(state.config.paths_info())
}

#[tauri::command]
pub async fn config_open_portable_config(state: State<'_, AppState>) -> AppResult<String> {
    state.config.open_portable_config()
}

#[tauri::command]
pub async fn config_download_mpv(
    app: AppHandle,
    state: State<'_, AppState>,
    mirror_url: Option<String>,
) -> AppResult<MpvDetectionResult> {
    state.config.download_mpv(&app, mirror_url).await
}

#[tauri::command]
pub async fn config_get_portable_status(state: State<'_, AppState>) -> AppResult<PortableStatus> {
    Ok(state.config.get_portable_status())
}

#[tauri::command]
pub async fn config_set_portable_mode(
    state: State<'_, AppState>,
    enabled: bool,
) -> AppResult<PortableStatus> {
    state.config.set_portable_mode(enabled)
}
