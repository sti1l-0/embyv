pub mod config;
pub mod danmaku;
pub mod emby;
pub mod error;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod mpv;
#[cfg(any(target_os = "android", target_os = "ios"))]
#[path = "mpv/mobile_stub.rs"]
pub mod mpv;
pub mod state;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod system;
#[cfg(any(target_os = "android", target_os = "ios"))]
#[path = "system/mobile_stub.rs"]
pub mod system;

use std::sync::Arc;
use tauri::Manager;

use crate::{
    config::ConfigState, danmaku::DanmakuState, emby::EmbyState, mpv::MpvState, state::AppState,
    system::SystemState,
};

#[tauri::command]
async fn mobile_get_brightness(
    app: tauri::AppHandle,
) -> Result<f32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<tauri_plugin_mobile_media::MobileMedia<tauri::Wry>>()
            .get_brightness()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mobile_set_brightness(
    app: tauri::AppHandle,
    value: f32,
) -> Result<f32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<tauri_plugin_mobile_media::MobileMedia<tauri::Wry>>()
            .set_brightness(value)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mobile_get_volume(
    app: tauri::AppHandle,
) -> Result<f32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<tauri_plugin_mobile_media::MobileMedia<tauri::Wry>>()
            .get_volume()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mobile_set_volume(
    app: tauri::AppHandle,
    value: f32,
) -> Result<f32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<tauri_plugin_mobile_media::MobileMedia<tauri::Wry>>()
            .set_volume(value)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_mobile_media::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("无法获取应用数据目录: {e}"))?;

            let config_state = Arc::new(
                ConfigState::init(app_data_dir)
                    .map_err(|e| format!("初始化配置状态失败: {e}"))?,
            );
            let initial_settings = tauri::async_runtime::block_on(config_state.get_settings());

            let emby_state = Arc::new(
                EmbyState::init(config_state.servers_file.clone())
                    .map_err(|e| format!("初始化 Emby 状态失败: {e}"))?,
            );
            let mpv_state = Arc::new(MpvState::new());
            let danmaku_state = Arc::new(
                DanmakuState::init(config_state.cache_dir.clone())
                    .map_err(|e| format!("初始化弹幕状态失败: {e}"))?,
            );
            let system_state = Arc::new(SystemState::new(
                initial_settings.shortcuts.boss_key.clone(),
                initial_settings.shortcuts.boss_key_enabled,
            ));

            let app_state = AppState::new(
                config_state,
                emby_state,
                mpv_state,
                danmaku_state,
                system_state,
            );
            system::setup_system_integration(app.handle(), &app_state)
                .map_err(|e| format!("初始化系统托盘与快捷键失败: {e}"))?;
            app.manage(app_state);
            Ok(())
        });

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.on_window_event(|window, event| {
        system::handle_window_event(window, event);
    });

    builder
        .invoke_handler(tauri::generate_handler![
            // Config, portable.mode & built-in mpv auto-downloader commands (9)
            config::commands::config_get_settings,
            config::commands::config_save_settings,
            config::commands::config_reset_settings,
            config::commands::config_detect_mpv,
            config::commands::config_get_paths,
            config::commands::config_open_portable_config,
            config::commands::config_download_mpv,
            config::commands::config_get_portable_status,
            config::commands::config_set_portable_mode,
            // Emby server, browse, detail, person, collections, trickplay & progress commands (24)
            emby::commands::emby_ping_server,
            emby::commands::emby_login,
            emby::commands::emby_get_servers,
            emby::commands::emby_switch_server,
            emby::commands::emby_remove_server,
            emby::commands::emby_get_views,
            emby::commands::emby_get_resume_items,
            emby::commands::emby_get_latest_items,
            emby::commands::emby_get_items,
            emby::commands::emby_search,
            emby::commands::emby_get_genres,
            emby::commands::emby_get_item_detail,
            emby::commands::emby_get_seasons,
            emby::commands::emby_get_episodes,
            emby::commands::emby_get_person_items,
            emby::commands::emby_get_collections,
            emby::commands::emby_get_collection_items,
            emby::commands::emby_get_trickplay_preview,
            emby::commands::emby_get_media_segments,
            emby::commands::emby_toggle_favorite,
            emby::commands::emby_toggle_played,
            emby::commands::emby_get_playback_info,
            emby::commands::emby_report_playing,
            emby::commands::emby_report_progress,
            emby::commands::emby_report_stopped,
            // Dual-mode mpv & Named Pipe JSON IPC commands (15)
            mpv::commands::mpv_play,
            mpv::commands::mpv_stop,
            mpv::commands::mpv_set_pause,
            mpv::commands::mpv_toggle_pause,
            mpv::commands::mpv_seek,
            mpv::commands::mpv_set_volume,
            mpv::commands::mpv_set_speed,
            mpv::commands::mpv_set_tracks,
            mpv::commands::mpv_set_zoom_mode,
            mpv::commands::mpv_set_shader_preset,
            mpv::commands::mpv_set_subtitle_style,
            mpv::commands::mpv_toggle_fullscreen,
            mpv::commands::mpv_focus_osd,
            mpv::commands::mpv_begin_window_drag,
            mpv::commands::mpv_get_state,
            mpv::commands::mpv_get_stats,
            mpv::commands::mpv_command,
            // Danmaku Open API, XML parser & ASS subtitle renderer commands (5)
            danmaku::commands::danmaku_auto_match,
            danmaku::commands::danmaku_search,
            danmaku::commands::danmaku_load_episode,
            danmaku::commands::danmaku_parse_xml,
            danmaku::commands::danmaku_render_ass,
            // System Tray & Global Win32 Boss Key commands (4)
            system::commands::system_update_boss_key,
            system::commands::system_hide_to_tray,
            system::commands::system_restore_from_tray,
            system::commands::system_quit_app,
            // Mobile native hardware brightness & volume commands (4)
            mobile_get_brightness,
            mobile_set_brightness,
            mobile_get_volume,
            mobile_set_volume,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Emby Media Client application");
}
