use tauri::{AppHandle, State};

use crate::{error::AppResult, state::AppState};

#[tauri::command]
pub async fn system_update_boss_key(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcut: String,
    enabled: bool,
) -> AppResult<bool> {
    let active = state
        .system
        .update_boss_key(&app, shortcut.clone(), enabled)
        .await?;

    let mut settings = state.config.get_settings().await;
    if settings.shortcuts.boss_key != shortcut.trim()
        || settings.shortcuts.boss_key_enabled != enabled
    {
        settings.shortcuts.boss_key = shortcut.trim().to_string();
        settings.shortcuts.boss_key_enabled = enabled;
        let _ = state.config.save_settings(settings).await;
    }

    Ok(active)
}

#[tauri::command]
pub async fn system_hide_to_tray(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    state.system.hide_to_tray(&app)
}

#[tauri::command]
pub async fn system_restore_from_tray(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    state.system.restore_from_tray(&app)
}

#[tauri::command]
pub async fn system_quit_app(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    state.system.quit_app(&app);
    Ok(())
}
