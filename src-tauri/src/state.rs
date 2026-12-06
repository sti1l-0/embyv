use std::sync::Arc;

use crate::{
    config::ConfigState, danmaku::DanmakuState, emby::EmbyState, mpv::MpvState,
    system::SystemState,
};

/// Root Tauri managed application state shared across `config`, `emby`, `mpv`, `danmaku`, and `system`.
#[derive(Clone)]
pub struct AppState {
    pub config: Arc<ConfigState>,
    pub emby: Arc<EmbyState>,
    pub mpv: Arc<MpvState>,
    pub danmaku: Arc<DanmakuState>,
    pub system: Arc<SystemState>,
}

impl AppState {
    pub fn new(
        config: Arc<ConfigState>,
        emby: Arc<EmbyState>,
        mpv: Arc<MpvState>,
        danmaku: Arc<DanmakuState>,
        system: Arc<SystemState>,
    ) -> Self {
        Self {
            config,
            emby,
            mpv,
            danmaku,
            system,
        }
    }
}
