//! System Tray (`tauri::tray::TrayIconBuilder`) & Global Win32 Boss Key (`RegisterHotKey`) integration.
//! Iteration 2 Wave 2 owner: `mpv-emby-spec`.

pub mod commands;

use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    RwLock as StdRwLock,
};

use serde_json::json;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, Window, WindowEvent,
};

use crate::{
    error::{AppError, AppResult},
    mpv::win32,
    state::AppState,
};

pub const SYSTEM_EVENT_BOSS_KEY_TRIGGERED: &str = "system://boss-key-triggered";
pub const SYSTEM_EVENT_TRAY_RESTORE: &str = "system://tray-restore";

#[cfg(target_os = "windows")]
const BOSS_HOTKEY_ID: i32 = 0x454D; // 'EM'
#[cfg(target_os = "windows")]
const WM_RELOAD_BOSS_HOTKEY: u32 = windows_sys::Win32::UI::WindowsAndMessaging::WM_APP + 1;

// Standard Win32 modifier & virtual-key constants (platform-independent for unit testing)
pub const HK_MOD_ALT: u32 = 0x0001;
pub const HK_MOD_CONTROL: u32 = 0x0002;
pub const HK_MOD_SHIFT: u32 = 0x0004;
pub const HK_MOD_WIN: u32 = 0x0008;
pub const HK_MOD_NOREPEAT: u32 = 0x4000;

/// Parses a human-readable or DOM `KeyboardEvent.code` shortcut string
/// (e.g. `"Ctrl+Alt+H"`, `"Alt+Backquote"`, `"Control+Shift+KeyB"`, `"F10"`)
/// into Win32 `(fsModifiers, vk)`.
pub fn parse_win32_hotkey(shortcut: &str) -> Option<(u32, u32)> {
    let trimmed = shortcut.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut mods: u32 = HK_MOD_NOREPEAT;
    let mut vk: Option<u32> = None;

    for raw_part in trimmed.split('+') {
        let token = raw_part.trim();
        if token.is_empty() {
            continue;
        }
        let lower = token.to_ascii_lowercase();
        match lower.as_str() {
            "ctrl" | "control" | "controlleft" | "controlright" => mods |= HK_MOD_CONTROL,
            "alt" | "option" | "altleft" | "altright" => mods |= HK_MOD_ALT,
            "shift" | "shiftleft" | "shiftright" => mods |= HK_MOD_SHIFT,
            "win" | "meta" | "super" | "metaleft" | "metaright" => mods |= HK_MOD_WIN,
            _ => {
                vk = parse_single_vk_token(token, &lower);
            }
        }
    }

    vk.map(|v| (mods, v))
}

fn parse_single_vk_token(raw: &str, lower: &str) -> Option<u32> {
    // KeyA .. KeyZ or single A .. Z
    if let Some(letter) = lower.strip_prefix("key") {
        if letter.len() == 1 {
            let b = letter.as_bytes()[0];
            if b.is_ascii_lowercase() {
                return Some((b - b'a' + b'A') as u32);
            }
        }
    }
    if raw.len() == 1 {
        let b = raw.as_bytes()[0];
        if b.is_ascii_alphabetic() {
            return Some(b.to_ascii_uppercase() as u32);
        }
        if b.is_ascii_digit() {
            return Some(b as u32);
        }
    }

    // Digit0 .. Digit9
    if let Some(digit) = lower.strip_prefix("digit") {
        if digit.len() == 1 && digit.as_bytes()[0].is_ascii_digit() {
            return Some(digit.as_bytes()[0] as u32);
        }
    }

    // F1 .. F24 (`VK_F1` = 0x70)
    if let Some(fnum_str) = lower.strip_prefix('f') {
        if let Ok(n) = fnum_str.parse::<u32>() {
            if (1..=24).contains(&n) {
                return Some(0x70 + (n - 1));
            }
        }
    }

    match lower {
        "space" | "spacebar" => Some(0x20),
        "tab" => Some(0x09),
        "enter" | "return" => Some(0x0D),
        "escape" | "esc" => Some(0x1B),
        "backspace" => Some(0x08),
        "insert" => Some(0x2D),
        "delete" | "del" => Some(0x2E),
        "home" => Some(0x24),
        "end" => Some(0x23),
        "pageup" => Some(0x21),
        "pagedown" => Some(0x22),
        "arrowleft" | "left" => Some(0x25),
        "arrowup" | "up" => Some(0x26),
        "arrowright" | "right" => Some(0x27),
        "arrowdown" | "down" => Some(0x28),
        "backquote" | "`" | "~" | "tilde" => Some(0xC0),
        "minus" | "-" => Some(0xBD),
        "equal" | "=" => Some(0xBB),
        "bracketleft" | "[" => Some(0xDB),
        "bracketright" | "]" => Some(0xDD),
        "backslash" | "\\" => Some(0xDC),
        "semicolon" | ";" => Some(0xBA),
        "quote" | "'" => Some(0xDE),
        "comma" | "," => Some(0xBC),
        "period" | "." => Some(0xBE),
        "slash" | "/" => Some(0xBF),
        _ => None,
    }
}

pub struct SystemState {
    boss_key: StdRwLock<String>,
    boss_key_enabled: AtomicBool,
    hidden_by_boss_key: AtomicBool,
    quitting: AtomicBool,
    hotkey_thread_id: AtomicU32,
}

impl SystemState {
    pub fn new(initial_boss_key: String, initial_enabled: bool) -> Self {
        Self {
            boss_key: StdRwLock::new(initial_boss_key),
            boss_key_enabled: AtomicBool::new(initial_enabled),
            hidden_by_boss_key: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            hotkey_thread_id: AtomicU32::new(0),
        }
    }

    pub fn is_quitting(&self) -> bool {
        self.quitting.load(Ordering::SeqCst)
    }

    pub fn current_boss_key_config(&self) -> (String, bool) {
        let key = self
            .boss_key
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|_| "Ctrl+Alt+H".to_string());
        let enabled = self.boss_key_enabled.load(Ordering::SeqCst);
        (key, enabled)
    }

    pub async fn update_boss_key(
        &self,
        _app: &AppHandle,
        shortcut: String,
        enabled: bool,
    ) -> AppResult<bool> {
        let cleaned = shortcut.trim().to_string();
        if enabled && parse_win32_hotkey(&cleaned).is_none() {
            return Err(AppError::InvalidInput(format!(
                "无效的老板键组合: {cleaned}"
            )));
        }

        if let Ok(mut guard) = self.boss_key.write() {
            *guard = cleaned;
        }
        self.boss_key_enabled.store(enabled, Ordering::SeqCst);

        #[cfg(target_os = "windows")]
        {
            let tid = self.hotkey_thread_id.load(Ordering::SeqCst);
            if tid != 0 {
                unsafe {
                    windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW(
                        tid,
                        WM_RELOAD_BOSS_HOTKEY,
                        0,
                        0,
                    );
                }
            }
        }

        Ok(enabled)
    }

    pub fn hide_to_tray(&self, app: &AppHandle) -> AppResult<()> {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.hide();
        }
        Ok(())
    }

    pub fn restore_from_tray(&self, app: &AppHandle) -> AppResult<()> {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.show();
            let _ = main_win.unminimize();
            let _ = main_win.set_focus();
        }
        if self.hidden_by_boss_key.swap(false, Ordering::SeqCst) {
            restore_mpv_windows_after_boss(app);
            let _ = app.emit(SYSTEM_EVENT_BOSS_KEY_TRIGGERED, json!({ "hidden": false }));
        }
        let _ = app.emit(SYSTEM_EVENT_TRAY_RESTORE, ());
        Ok(())
    }

    pub fn quit_app(&self, app: &AppHandle) {
        self.quitting.store(true, Ordering::SeqCst);
        #[cfg(target_os = "windows")]
        {
            let tid = self.hotkey_thread_id.load(Ordering::SeqCst);
            if tid != 0 {
                unsafe {
                    windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW(
                        tid,
                        windows_sys::Win32::UI::WindowsAndMessaging::WM_QUIT,
                        0,
                        0,
                    );
                }
            }
        }
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Some(state) = app_clone.try_state::<AppState>() {
                let _ = state.mpv.stop_active(&app_clone, &state).await;
            }
            app_clone.exit(0);
        });
    }
}

/// Toggle Boss Key hide/restore across `main`, `player-osd`, and native `mpv.exe` windows.
pub async fn toggle_boss_mode(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };

    let currently_hidden = state.system.hidden_by_boss_key.load(Ordering::SeqCst);
    if !currently_hidden {
        state.system.hidden_by_boss_key.store(true, Ordering::SeqCst);

        // 1. Pause active mpv playback immediately so audio stops
        if state.mpv.has_active_session().await {
            let _ = state.mpv.set_pause(app, true).await;
        }

        // 2. Hide native mpv video HWND
        set_mpv_hwnd_visibility(state.mpv.current_mpv_hwnd(), false);

        // 3. Hide `player-osd` overlay and `main` window
        if let Some(osd_win) = app.get_webview_window(win32::PLAYER_OSD_WINDOW_LABEL) {
            let _ = osd_win.hide();
        }
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.hide();
        }

        let _ = app.emit(SYSTEM_EVENT_BOSS_KEY_TRIGGERED, json!({ "hidden": true }));
    } else {
        state
            .system
            .hidden_by_boss_key
            .store(false, Ordering::SeqCst);

        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.show();
            let _ = main_win.unminimize();
            let _ = main_win.set_focus();
        }

        restore_mpv_windows_after_boss(app);
        let _ = app.emit(SYSTEM_EVENT_BOSS_KEY_TRIGGERED, json!({ "hidden": false }));
    }
}

fn restore_mpv_windows_after_boss(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let mpv_hwnd = state.mpv.current_mpv_hwnd();
    if mpv_hwnd != 0 {
        set_mpv_hwnd_visibility(mpv_hwnd, true);
    }

    if let Some(osd_win) = app.get_webview_window(win32::PLAYER_OSD_WINDOW_LABEL) {
        let _ = osd_win.show();
        let _ = osd_win.set_focus();
        if let Some(osd_hwnd) = win32::extract_hwnd_isize(&osd_win) {
            if mpv_hwnd != 0 {
                win32::sync_mpv_bounds_to_osd(osd_hwnd, mpv_hwnd);
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn set_mpv_hwnd_visibility(mpv_hwnd: isize, visible: bool) {
    if mpv_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE};
    unsafe {
        ShowWindow(
            mpv_hwnd as _,
            if visible { SW_SHOWNOACTIVATE } else { SW_HIDE },
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn set_mpv_hwnd_visibility(_mpv_hwnd: isize, _visible: bool) {}

/// Attaches the System Tray icon/menu and spawns the global Win32 `WM_HOTKEY` Boss Key listener.
pub fn setup_system_integration(app: &AppHandle, state: &AppState) -> AppResult<()> {
    // Touch `NIM_ADD` symbol so `Win32_UI_Shell` feature stays warning-free
    #[cfg(target_os = "windows")]
    {
        let _ = windows_sys::Win32::UI::Shell::NIM_ADD;
    }

    // 1. Build System Tray Icon & Context Menu
    let show_item = MenuItem::with_id(app, "show_main", "显示 Embyv", true, None::<&str>)
        .map_err(|e| AppError::Internal(format!("创建托盘菜单失败: {e}")))?;
    let pause_item = MenuItem::with_id(app, "toggle_pause", "暂停 / 继续播放", true, None::<&str>)
        .map_err(|e| AppError::Internal(format!("创建托盘菜单失败: {e}")))?;
    let boss_item = MenuItem::with_id(app, "boss_toggle", "老板键隐藏 / 恢复", true, None::<&str>)
        .map_err(|e| AppError::Internal(format!("创建托盘菜单失败: {e}")))?;
    let separator = PredefinedMenuItem::separator(app)
        .map_err(|e| AppError::Internal(format!("创建托盘分隔线失败: {e}")))?;
    let quit_item = MenuItem::with_id(app, "quit", "退出 Embyv", true, None::<&str>)
        .map_err(|e| AppError::Internal(format!("创建托盘退出项失败: {e}")))?;

    let tray_menu = Menu::with_items(
        app,
        &[&show_item, &pause_item, &boss_item, &separator, &quit_item],
    )
    .map_err(|e| AppError::Internal(format!("组装托盘菜单失败: {e}")))?;

    let mut tray_builder = TrayIconBuilder::with_id("embyv-main-tray")
        .menu(&tray_menu)
        .tooltip("Embyv")
        .show_menu_on_left_click(false)
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            "show_main" => {
                if let Some(st) = app_handle.try_state::<AppState>() {
                    let _ = st.system.restore_from_tray(app_handle);
                }
            }
            "toggle_pause" => {
                let app_clone = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(st) = app_clone.try_state::<AppState>() {
                        let _ = st.mpv.toggle_pause(&app_clone).await;
                    }
                });
            }
            "boss_toggle" => {
                let app_clone = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    toggle_boss_mode(&app_clone).await;
                });
            }
            "quit" => {
                if let Some(st) = app_handle.try_state::<AppState>() {
                    st.system.quit_app(app_handle);
                } else {
                    app_handle.exit(0);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app_handle = tray.app_handle();
                if let Some(st) = app_handle.try_state::<AppState>() {
                    let _ = st.system.restore_from_tray(app_handle);
                }
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
    }

    let _tray = tray_builder
        .build(app)
        .map_err(|e| AppError::Internal(format!("初始化系统托盘失败: {e}")))?;

    // 2. Spawn Dedicated Win32 Global Boss Key Thread
    #[cfg(target_os = "windows")]
    spawn_win32_boss_hotkey_thread(app.clone(), state.system.clone());

    Ok(())
}

#[cfg(target_os = "windows")]
fn spawn_win32_boss_hotkey_thread(app: AppHandle, system_state: std::sync::Arc<SystemState>) {
    std::thread::Builder::new()
        .name("win32-boss-hotkey".to_string())
        .spawn(move || unsafe {
            use windows_sys::Win32::{
                System::Threading::GetCurrentThreadId,
                UI::{
                    Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey},
                    WindowsAndMessaging::{
                        GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY,
                    },
                },
            };

            let mut msg: MSG = std::mem::zeroed();
            // Force Win32 message queue creation before publishing thread ID
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);

            let tid = GetCurrentThreadId();
            system_state.hotkey_thread_id.store(tid, Ordering::SeqCst);

            let apply_registration = |sys: &SystemState| {
                let _ = UnregisterHotKey(std::ptr::null_mut(), BOSS_HOTKEY_ID);
                let (key_str, enabled) = sys.current_boss_key_config();
                if enabled {
                    if let Some((mods, vk)) = parse_win32_hotkey(&key_str) {
                        let _ = RegisterHotKey(std::ptr::null_mut(), BOSS_HOTKEY_ID, mods, vk);
                    }
                }
            };

            apply_registration(&system_state);

            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && msg.wParam == (BOSS_HOTKEY_ID as usize) {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        toggle_boss_mode(&app_clone).await;
                    });
                } else if msg.message == WM_RELOAD_BOSS_HOTKEY {
                    apply_registration(&system_state);
                }
            }

            let _ = UnregisterHotKey(std::ptr::null_mut(), BOSS_HOTKEY_ID);
        })
        .ok();
}

/// Intercepts `CloseRequested` on the `main` window when `minimize_to_tray` is active.
pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    if let WindowEvent::CloseRequested { api, .. } = event {
        let app = window.app_handle();
        if let Some(state) = app.try_state::<AppState>() {
            if !state.system.is_quitting() && state.config.minimize_to_tray_enabled() {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_win32_hotkey_combinations() {
        let (mods, vk) = parse_win32_hotkey("Ctrl+Alt+H").expect("Ctrl+Alt+H");
        assert_eq!(mods, HK_MOD_NOREPEAT | HK_MOD_CONTROL | HK_MOD_ALT);
        assert_eq!(vk, b'H' as u32);

        let (mods2, vk2) = parse_win32_hotkey("Alt+Backquote").expect("Alt+Backquote");
        assert_eq!(mods2, HK_MOD_NOREPEAT | HK_MOD_ALT);
        assert_eq!(vk2, 0xC0);

        let (mods3, vk3) = parse_win32_hotkey("F10").expect("F10");
        assert_eq!(mods3, HK_MOD_NOREPEAT);
        assert_eq!(vk3, 0x70 + 9);

        let (mods4, vk4) =
            parse_win32_hotkey("Control+Shift+KeyB").expect("Control+Shift+KeyB");
        assert_eq!(mods4, HK_MOD_NOREPEAT | HK_MOD_CONTROL | HK_MOD_SHIFT);
        assert_eq!(vk4, b'B' as u32);

        assert!(parse_win32_hotkey("").is_none());
        assert!(parse_win32_hotkey("Ctrl+Shift").is_none());
    }
}
