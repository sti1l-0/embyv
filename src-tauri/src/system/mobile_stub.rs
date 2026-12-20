//! Mobile stub for `crate::system` (no system tray or global Win32 boss key on Android/iOS).

pub mod commands;

use tauri::AppHandle;

use crate::{error::AppResult, state::AppState};

#[derive(Default)]
pub struct SystemState;

impl SystemState {
    pub fn new(_boss_key: String, _boss_key_enabled: bool) -> Self {
        Self
    }

    pub async fn update_boss_key(
        &self,
        _app: &AppHandle,
        _shortcut: String,
        _enabled: bool,
    ) -> AppResult<bool> {
        Ok(false)
    }

    pub fn hide_to_tray(&self, _app: &AppHandle) -> AppResult<()> {
        Ok(())
    }

    pub fn restore_from_tray(&self, _app: &AppHandle) -> AppResult<()> {
        Ok(())
    }

    pub fn quit_app(&self, app: &AppHandle) {
        app.exit(0);
    }
}

pub fn setup_system_integration(_app: &AppHandle, _state: &AppState) -> AppResult<()> {
    Ok(())
}
