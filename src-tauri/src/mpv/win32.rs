use std::{
    sync::{
        atomic::{AtomicBool, AtomicIsize, Ordering},
        Arc,
    },
    time::Duration,
};

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

static OSD_IN_SIZEMOVE: AtomicBool = AtomicBool::new(false);
static OSD_CUSTOM_DRAG_ACTIVE: AtomicBool = AtomicBool::new(false);

use crate::{
    error::{AppError, AppResult},
    state::AppState,
};

pub const PLAYER_OSD_WINDOW_LABEL: &str = "player-osd";

/// Extracts the raw Win32 `HWND` as an `isize` so it is `Send + Sync` across async tasks.
#[cfg(target_os = "windows")]
pub fn extract_hwnd_isize(window: &WebviewWindow) -> Option<isize> {
    let handle = window.window_handle().ok()?;
    match handle.as_raw() {
        RawWindowHandle::Win32(win32) => Some(win32.hwnd.get()),
        _ => None,
    }
}

#[cfg(not(target_os = "windows"))]
pub fn extract_hwnd_isize(_window: &WebviewWindow) -> Option<isize> {
    None
}

/// Reads the physical screen bounds `(left, top, width, height)` of a Win32 window.
#[cfg(target_os = "windows")]
pub fn get_window_physical_bounds(hwnd: isize) -> Option<(i32, i32, i32, i32)> {
    if hwnd == 0 {
        return None;
    }
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;

    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let ok = unsafe { GetWindowRect(hwnd as _, &mut rect) };
    if ok == 0 {
        return None;
    }
    let width = (rect.right - rect.left).max(1);
    let height = (rect.bottom - rect.top).max(1);
    Some((rect.left, rect.top, width, height))
}

#[cfg(not(target_os = "windows"))]
pub fn get_window_physical_bounds(_hwnd: isize) -> Option<(i32, i32, i32, i32)> {
    None
}

#[cfg(target_os = "windows")]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: windows_sys::Win32::Foundation::HWND,
        dwattribute: u32,
        pvattribute: *const core::ffi::c_void,
        cbattribute: u32,
    ) -> i32;
    fn DwmFlush() -> i32;
}

#[cfg(target_os = "windows")]
const DWMWA_NCRENDERING_POLICY: u32 = 2;
#[cfg(target_os = "windows")]
const DWMNCRP_DISABLED: u32 = 1;
#[cfg(target_os = "windows")]
const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;
#[cfg(target_os = "windows")]
const OSD_FRAMELESS_SUBCLASS_ID: usize = 0x454D_4259; // "EMBY"

#[cfg(target_os = "windows")]
unsafe fn disable_dwm_nc_rendering(hwnd: isize) {
    if hwnd == 0 {
        return;
    }
    let policy: u32 = DWMNCRP_DISABLED;
    let _ = DwmSetWindowAttribute(
        hwnd as _,
        DWMWA_NCRENDERING_POLICY,
        &policy as *const u32 as *const core::ffi::c_void,
        core::mem::size_of::<u32>() as u32,
    );
    let disable_transitions: i32 = 1;
    let _ = DwmSetWindowAttribute(
        hwnd as _,
        DWMWA_TRANSITIONS_FORCEDISABLED,
        &disable_transitions as *const i32 as *const core::ffi::c_void,
        core::mem::size_of::<i32>() as u32,
    );
}

/// Clears the 32bpp `DwmEnableBlurBehindWindow` GDI redirection bitmap of `osd_hwnd`
/// to `0x00000000` (`R=0, G=0, B=0, A=0` transparent black) so stale classic/UXTheme
/// non-client pixels can never occlude `mpv_hwnd` underneath WebView2's DirectComposition layer.
#[cfg(target_os = "windows")]
pub fn clear_osd_redirection_surface(osd_hwnd: isize) {
    if osd_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{GetWindowDC, PatBlt, ReleaseDC, BLACKNESS};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;

    unsafe {
        let mut wr = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(osd_hwnd as _, &mut wr) != 0 {
            let w = (wr.right - wr.left).max(1);
            let h = (wr.bottom - wr.top).max(1);
            let hdc = GetWindowDC(osd_hwnd as _);
            if !hdc.is_null() {
                let _ = PatBlt(hdc, 0, 0, w, h, BLACKNESS);
                let _ = ReleaseDC(osd_hwnd as _, hdc);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn clear_osd_redirection_surface(_osd_hwnd: isize) {}

/// Win32 `WndProc` subclass installed on `osd_hwnd` (on Tauri's main UI thread):
/// 1. Intercepts `WM_STYLECHANGING (GWL_STYLE)` so `tao` can never re-apply `WS_CAPTION`
///    during `set_fullscreen` / `ShowWindow` / `apply_diff`, keeping `osd_hwnd` a valid `WS_POPUP`.
/// 2. Rewrites `lParam = -1` on `WM_NCACTIVATE` so `DefWindowProcW` never repaints a 30px
///    classic/UXTheme caption bar into `osd_hwnd`'s GDI redirection bitmap on `Alt+Tab` or focus change.
/// 3. Suppresses `WM_NCPAINT` and clears `WM_ERASEBKGND` to `0x00000000` transparent black (`BLACKNESS`).
#[cfg(target_os = "windows")]
unsafe extern "system" fn osd_frameless_subclass_proc(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows_sys::Win32::Foundation::WPARAM,
    lparam: windows_sys::Win32::Foundation::LPARAM,
    uidsubclass: usize,
    _dwrefdata: usize,
) -> windows_sys::Win32::Foundation::LRESULT {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{PatBlt, BLACKNESS};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClientRect, GWL_STYLE, STYLESTRUCT, WM_ERASEBKGND, WM_NCACTIVATE, WM_NCDESTROY,
        WM_NCPAINT, WM_SETTEXT, WM_STYLECHANGING, WS_BORDER, WS_CAPTION, WS_CLIPCHILDREN,
        WS_CLIPSIBLINGS, WS_DLGFRAME, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
    };

    match msg {
        WM_STYLECHANGING if (wparam as i32) == GWL_STYLE => {
            if lparam != 0 {
                let ss = &mut *(lparam as *mut STYLESTRUCT);
                let strip = WS_CAPTION | WS_THICKFRAME | WS_DLGFRAME | WS_BORDER | WS_SYSMENU;
                ss.styleNew =
                    (ss.styleNew & !strip) | WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS;
            }
            0
        }
        WM_NCPAINT => 0,
        WM_NCACTIVATE => {
            let res = DefSubclassProc(hwnd, msg, wparam, lparam);
            clear_osd_redirection_surface(hwnd as isize);
            res
        }
        WM_ERASEBKGND => {
            let mut rc = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if GetClientRect(hwnd, &mut rc) != 0 {
                let hdc = wparam as windows_sys::Win32::Graphics::Gdi::HDC;
                if !hdc.is_null() {
                    let _ = PatBlt(
                        hdc,
                        0,
                        0,
                        (rc.right - rc.left).max(1),
                        (rc.bottom - rc.top).max(1),
                        BLACKNESS,
                    );
                }
            }
            1
        }
        WM_SETTEXT => {
            let res = DefSubclassProc(hwnd, msg, wparam, lparam);
            clear_osd_redirection_surface(hwnd as isize);
            res
        }
        WM_NCDESTROY => {
            let _ = RemoveWindowSubclass(hwnd, Some(osd_frameless_subclass_proc), uidsubclass);
            DefSubclassProc(hwnd, msg, wparam, lparam)
        }
        _ => DefSubclassProc(hwnd, msg, wparam, lparam),
    }
}

/// Must be called on Tauri's main UI thread (the thread that owns `osd_hwnd`).
/// Installs `osd_frameless_subclass_proc`, strips `WS_CAPTION` -> `WS_POPUP`, disables DWM
/// non-client rendering, and wipes `osd_hwnd`'s redirection surface to transparent black.
#[cfg(target_os = "windows")]
pub fn install_osd_frameless_subclass_on_ui_thread(osd_hwnd: isize) {
    if osd_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::Shell::SetWindowSubclass;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
        WS_BORDER, WS_CAPTION, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_DLGFRAME, WS_EX_APPWINDOW,
        WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_STATICEDGE, WS_EX_TOOLWINDOW,
        WS_EX_WINDOWEDGE, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
    };

    unsafe {
        disable_dwm_nc_rendering(osd_hwnd);
        let _ = SetWindowSubclass(
            osd_hwnd as _,
            Some(osd_frameless_subclass_proc),
            OSD_FRAMELESS_SUBCLASS_ID,
            0,
        );

        let cur_style = (GetWindowLongPtrW(osd_hwnd as _, GWL_STYLE) as usize) as u32;
        let strip_style = WS_CAPTION | WS_THICKFRAME | WS_DLGFRAME | WS_BORDER | WS_SYSMENU;
        let next_style = (cur_style & !strip_style) | WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS;
        let mut style_changed = false;
        if next_style != cur_style {
            SetWindowLongPtrW(osd_hwnd as _, GWL_STYLE, (next_style as i32) as isize);
            style_changed = true;
        }

        let cur_ex = (GetWindowLongPtrW(osd_hwnd as _, GWL_EXSTYLE) as usize) as u32;
        let strip_ex = WS_EX_DLGMODALFRAME
            | WS_EX_WINDOWEDGE
            | WS_EX_CLIENTEDGE
            | WS_EX_STATICEDGE
            | WS_EX_TOOLWINDOW;
        let next_ex = (cur_ex & !strip_ex) | WS_EX_APPWINDOW;
        if next_ex != cur_ex {
            SetWindowLongPtrW(osd_hwnd as _, GWL_EXSTYLE, (next_ex as i32) as isize);
            style_changed = true;
        }

        if style_changed {
            let _ = SetWindowPos(
                osd_hwnd as _,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOZORDER
                    | SWP_NOOWNERZORDER
                    | SWP_NOACTIVATE
                    | SWP_FRAMECHANGED,
            );
        }
    }

    clear_osd_redirection_surface(osd_hwnd);
}

#[cfg(not(target_os = "windows"))]
pub fn install_osd_frameless_subclass_on_ui_thread(_osd_hwnd: isize) {}

/// Hard-strips all Win32 non-client caption/border chrome from `mpv_hwnd`, converts it into a
/// pure client-only `WS_POPUP` tool window (`WS_EX_TOOLWINDOW`), clears its native window title,
/// and forces Windows DWM (`SWP_FRAMECHANGED`) to discard any translucent caption bar in fullscreen
/// or after `Alt+Tab` focus transitions.
#[cfg(target_os = "windows")]
pub fn strip_mpv_window_chrome(mpv_hwnd: isize) {
    if mpv_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, SetWindowTextW, GWL_EXSTYLE, GWL_STYLE,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
        WS_BORDER, WS_CAPTION, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_DLGFRAME, WS_EX_APPWINDOW,
        WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_NOACTIVATE, WS_EX_STATICEDGE,
        WS_EX_TOOLWINDOW, WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU,
        WS_THICKFRAME,
    };

    unsafe {
        disable_dwm_nc_rendering(mpv_hwnd);

        let cur_style = (GetWindowLongPtrW(mpv_hwnd as _, GWL_STYLE) as usize) as u32;
        let strip_style = WS_CAPTION
            | WS_THICKFRAME
            | WS_DLGFRAME
            | WS_BORDER
            | WS_SYSMENU
            | WS_MINIMIZEBOX
            | WS_MAXIMIZEBOX;
        let new_style = (cur_style & !strip_style) | WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS;
        SetWindowLongPtrW(mpv_hwnd as _, GWL_STYLE, (new_style as i32) as isize);

        let cur_exstyle = (GetWindowLongPtrW(mpv_hwnd as _, GWL_EXSTYLE) as usize) as u32;
        let strip_exstyle = WS_EX_DLGMODALFRAME
            | WS_EX_WINDOWEDGE
            | WS_EX_CLIENTEDGE
            | WS_EX_STATICEDGE
            | WS_EX_APPWINDOW;
        let new_exstyle = (cur_exstyle & !strip_exstyle) | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
        SetWindowLongPtrW(mpv_hwnd as _, GWL_EXSTYLE, (new_exstyle as i32) as isize);

        let empty_title: [u16; 1] = [0];
        let _ = SetWindowTextW(mpv_hwnd as _, empty_title.as_ptr());

        let _ = SetWindowPos(
            mpv_hwnd as _,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOMOVE
                | SWP_NOSIZE
                | SWP_NOZORDER
                | SWP_NOOWNERZORDER
                | SWP_NOACTIVATE
                | SWP_FRAMECHANGED,
        );
    }
}

#[cfg(not(target_os = "windows"))]
pub fn strip_mpv_window_chrome(_mpv_hwnd: isize) {}

/// Ensures `osd_hwnd` keeps `WS_EX_APPWINDOW` (and clears `WS_EX_TOOLWINDOW`) so that even when
/// `GWLP_HWNDPARENT` links it as an owned overlay above `mpv_hwnd`, Windows Taskbar and `Alt+Tab`
/// always display a single clean `Embyv` player window entry.
#[cfg(target_os = "windows")]
fn ensure_osd_appwindow_style(osd_hwnd: isize) {
    if osd_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, WS_EX_APPWINDOW,
        WS_EX_TOOLWINDOW,
    };

    unsafe {
        let cur_ex = (GetWindowLongPtrW(osd_hwnd as _, GWL_EXSTYLE) as usize) as u32;
        let next_ex = (cur_ex & !WS_EX_TOOLWINDOW) | WS_EX_APPWINDOW;
        if next_ex != cur_ex {
            SetWindowLongPtrW(osd_hwnd as _, GWL_EXSTYLE, (next_ex as i32) as isize);
            let _ = SetWindowPos(
                osd_hwnd as _,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOZORDER
                    | SWP_NOOWNERZORDER
                    | SWP_NOACTIVATE
                    | SWP_FRAMECHANGED,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn ensure_osd_appwindow_style(_osd_hwnd: isize) {}

/// Establishes the Win32 Owned Overlay relationship (`GWLP_HWNDPARENT`) so `osd_hwnd`
/// stays strictly above `mpv_hwnd` with full DWM DirectComposition per-pixel alpha,
/// strips all native DWM chrome from `mpv_hwnd`, and aligns `mpv_hwnd` to `osd_hwnd`'s exact
/// physical screen coordinates.
#[cfg(target_os = "windows")]
pub fn bind_osd_to_mpv_hwnd(osd_hwnd: isize, mpv_hwnd: isize) {
    if osd_hwnd == 0 || mpv_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, HWND_TOP, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
    };

    strip_mpv_window_chrome(mpv_hwnd);

    unsafe {
        if let Some((left, top, width, height)) = get_window_physical_bounds(osd_hwnd) {
            SetWindowPos(
                mpv_hwnd as _,
                std::ptr::null_mut(),
                left,
                top,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
            );
            SetWindowLongPtrW(osd_hwnd as _, GWLP_HWNDPARENT, mpv_hwnd);
            ensure_osd_appwindow_style(osd_hwnd);
            clear_osd_redirection_surface(osd_hwnd);
            SetWindowPos(
                osd_hwnd as _,
                HWND_TOP,
                left,
                top,
                width,
                height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
            );
            clear_osd_redirection_surface(osd_hwnd);
        } else {
            SetWindowLongPtrW(osd_hwnd as _, GWLP_HWNDPARENT, mpv_hwnd);
            ensure_osd_appwindow_style(osd_hwnd);
            clear_osd_redirection_surface(osd_hwnd);
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn bind_osd_to_mpv_hwnd(_osd_hwnd: isize, _mpv_hwnd: isize) {}

/// Synchronizes `mpv_hwnd` position and dimensions to match `osd_hwnd` without stealing focus,
/// automatically re-stripping `mpv_hwnd` chrome if `mpv`'s `vo_w32` ever restores `WS_CAPTION`.
#[cfg(target_os = "windows")]
pub fn sync_mpv_bounds_to_osd(osd_hwnd: isize, mpv_hwnd: isize) {
    if osd_hwnd == 0 || mpv_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_NOACTIVATE, SWP_NOOWNERZORDER,
        SWP_NOZORDER, WS_CAPTION, WS_THICKFRAME,
    };

    unsafe {
        let cur_style = (GetWindowLongPtrW(mpv_hwnd as _, GWL_STYLE) as usize) as u32;
        if (cur_style & (WS_CAPTION | WS_THICKFRAME)) != 0 {
            strip_mpv_window_chrome(mpv_hwnd);
        }
    }

    if let Some((left, top, width, height)) = get_window_physical_bounds(osd_hwnd) {
        unsafe {
            SetWindowPos(
                mpv_hwnd as _,
                std::ptr::null_mut(),
                left,
                top,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER,
            );
        }
    }
}

/// Custom VSync-locked (`DwmFlush`) `GetCursorPos` + `SetWindowPos` window drag for
/// `player-osd` + live `mpv_hwnd` running on a dedicated OS thread.
/// Completely bypasses Windows 11's laggy `SC_MOVE` modal loop (`data-tauri-drag-region`)
/// AND avoids Windows's 15.6ms default timer granularity by locking 1:1 to the monitor's
/// native DWM compositor VSync (60Hz / 120Hz / 144Hz / 165Hz / 240Hz+).
#[cfg(target_os = "windows")]
pub fn start_osd_custom_drag(app: AppHandle) {
    if OSD_CUSTOM_DRAG_ACTIVE.swap(true, Ordering::SeqCst) {
        return;
    }

    let Some(osd_win) = app.get_webview_window(PLAYER_OSD_WINDOW_LABEL) else {
        OSD_CUSTOM_DRAG_ACTIVE.store(false, Ordering::SeqCst);
        return;
    };
    let Some(osd_hwnd) = extract_hwnd_isize(&osd_win) else {
        OSD_CUSTOM_DRAG_ACTIVE.store(false, Ordering::SeqCst);
        return;
    };

    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, SetWindowPos, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOOWNERZORDER,
        SWP_NOSIZE, SWP_NOZORDER,
    };

    let mut start_pt = POINT { x: 0, y: 0 };
    let got_cursor = unsafe { GetCursorPos(&mut start_pt) != 0 };
    let Some((orig_x, orig_y, _, _)) = get_window_physical_bounds(osd_hwnd) else {
        OSD_CUSTOM_DRAG_ACTIVE.store(false, Ordering::SeqCst);
        return;
    };
    if !got_cursor {
        OSD_CUSTOM_DRAG_ACTIVE.store(false, Ordering::SeqCst);
        return;
    }

    OSD_IN_SIZEMOVE.store(true, Ordering::SeqCst);

    std::thread::spawn(move || {
        // Elevate drag thread priority so DwmFlush wakeups are never delayed by background work
        use windows_sys::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
        };
        unsafe {
            let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        }

        let _ = app.emit_to(PLAYER_OSD_WINDOW_LABEL, "mpv://drag-state", true);

        let mpv_hwnd = app
            .try_state::<AppState>()
            .map(|s| s.mpv.active_mpv_hwnd_val())
            .unwrap_or(0);

        // Lock 1:1 to DWM compositor VSync (`DwmFlush`) -> matches exact monitor refresh rate
        let mut last_x = orig_x;
        let mut last_y = orig_y;
        loop {
            let pressed = unsafe { (GetAsyncKeyState(VK_LBUTTON as i32) as u16) & 0x8000 != 0 };
            if !pressed {
                break;
            }
            let mut cur_pt = POINT { x: 0, y: 0 };
            if unsafe { GetCursorPos(&mut cur_pt) != 0 } {
                let next_x = orig_x + (cur_pt.x - start_pt.x);
                let next_y = orig_y + (cur_pt.y - start_pt.y);
                if next_x != last_x || next_y != last_y {
                    unsafe {
                        if mpv_hwnd != 0 {
                            SetWindowPos(
                                mpv_hwnd as _,
                                std::ptr::null_mut(),
                                next_x,
                                next_y,
                                0,
                                0,
                                SWP_NOSIZE
                                    | SWP_NOZORDER
                                    | SWP_NOACTIVATE
                                    | SWP_NOOWNERZORDER
                                    | SWP_ASYNCWINDOWPOS,
                            );
                        }
                        SetWindowPos(
                            osd_hwnd as _,
                            std::ptr::null_mut(),
                            next_x,
                            next_y,
                            0,
                            0,
                            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                        );
                    }
                    last_x = next_x;
                    last_y = next_y;
                }
            }
            // Wait for the exact next DWM compositor VSync; fall back to 4ms sleep if DWM is unavailable
            let hr = unsafe { DwmFlush() };
            if hr < 0 {
                std::thread::sleep(Duration::from_millis(4));
            }
        }

        // Mouse released: one final exact alignment to guarantee zero residual offset
        let latest_mpv_hwnd = app
            .try_state::<AppState>()
            .map(|s| s.mpv.active_mpv_hwnd_val())
            .unwrap_or(mpv_hwnd);
        if latest_mpv_hwnd != 0 {
            sync_mpv_bounds_to_osd(osd_hwnd, latest_mpv_hwnd);
        }
        OSD_IN_SIZEMOVE.store(false, Ordering::SeqCst);
        OSD_CUSTOM_DRAG_ACTIVE.store(false, Ordering::SeqCst);
        let _ = app.emit_to(PLAYER_OSD_WINDOW_LABEL, "mpv://drag-state", false);
    });
}

#[cfg(not(target_os = "windows"))]
pub fn start_osd_custom_drag(_app: AppHandle) {}

/// Restores and focuses the main Embyv window (call BEFORE closing `player-osd` so our
/// process still holds Windows Foreground Window privilege).
pub fn restore_and_focus_main_window(app: &AppHandle) {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
        #[cfg(target_os = "windows")]
        if let Some(main_hwnd) = extract_hwnd_isize(&main_win) {
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                use windows_sys::Win32::UI::WindowsAndMessaging::{
                    BringWindowToTop, SetForegroundWindow,
                };
                unsafe {
                    let _ = BringWindowToTop(main_hwnd as _);
                    let _ = SetForegroundWindow(main_hwnd as _);
                }
                if let Some(mw) = app_clone.get_webview_window("main") {
                    let _ = mw.set_focus();
                }
            });
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn sync_mpv_bounds_to_osd(_osd_hwnd: isize, _mpv_hwnd: isize) {}

/// Clears the Win32 owner link on `osd_hwnd` before tearing down `mpv.exe` or closing the OSD window.
#[cfg(target_os = "windows")]
pub fn detach_osd_owner(osd_hwnd: isize) {
    if osd_hwnd == 0 {
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowLongPtrW, GWLP_HWNDPARENT};
    unsafe {
        SetWindowLongPtrW(osd_hwnd as _, GWLP_HWNDPARENT, 0);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn detach_osd_owner(_osd_hwnd: isize) {}

/// Returns `true` when it is polite and safe to move Win32 + WebView2 keyboard focus onto `osd_hwnd`:
/// - `fg == 0` (transient null foreground while `main` hides or `mpv_hwnd` deactivates),
/// - `fg == osd_hwnd` or a child of `osd_hwnd` (ensuring inner WebView2 child HWND gets `MoveFocus`),
/// - `fg == mpv_hwnd` (`mpv.exe` should never hold keyboard focus over `player-osd`), or
/// - `allow_from_app_windows` is `true` AND `fg` belongs to our own `Embyv` process (`std::process::id()`).
/// Never steals focus if the user `Alt+Tab`bed to an external application.
#[cfg(target_os = "windows")]
pub fn should_transfer_focus_to_osd(
    osd_hwnd: isize,
    mpv_hwnd: isize,
    allow_from_app_windows: bool,
) -> bool {
    if osd_hwnd == 0 {
        return false;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, IsChild,
    };

    unsafe {
        let fg = GetForegroundWindow() as isize;
        if fg == 0 || fg == osd_hwnd {
            return true;
        }
        if mpv_hwnd != 0 && fg == mpv_hwnd {
            return true;
        }
        if IsChild(osd_hwnd as _, fg as _) != 0 {
            return true;
        }
        if allow_from_app_windows {
            let mut fg_pid: u32 = 0;
            GetWindowThreadProcessId(fg as _, &mut fg_pid);
            if fg_pid == std::process::id() {
                return true;
            }
        }
        false
    }
}

#[cfg(not(target_os = "windows"))]
pub fn should_transfer_focus_to_osd(
    _osd_hwnd: isize,
    _mpv_hwnd: isize,
    _allow_from_app_windows: bool,
) -> bool {
    false
}

/// Politely activates `player-osd` using Tauri's native `WebviewWindow::set_focus()` AND
/// Microsoft's official `ICoreWebView2Controller::MoveFocus(PROGRAMMATIC)` (`with_webview`).
/// IMPORTANT: Must be called from a non-UI thread (e.g. Tokio task), never synchronously
/// inside `run_on_main_thread` or `on_window_event`, and never calling raw `SetActiveWindow`
/// or detaching `AttachThreadInput` which would steal/break WebView2 keyboard routing.
pub fn focus_osd_window_if_app_active(
    app: &AppHandle,
    osd_hwnd: isize,
    mpv_hwnd: isize,
    allow_from_app_windows: bool,
) {
    if osd_hwnd == 0 || !should_transfer_focus_to_osd(osd_hwnd, mpv_hwnd, allow_from_app_windows) {
        return;
    }

    if let Some(osd_win) = app.get_webview_window(PLAYER_OSD_WINDOW_LABEL) {
        let _ = osd_win.unminimize();
        let _ = osd_win.show();
        let _ = osd_win.set_focus();
        let _ = osd_win.with_webview(|wv| {
            #[cfg(target_os = "windows")]
            unsafe {
                // Default::default() == COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC (0)
                let _ = wv.controller().MoveFocus(Default::default());
            }
        });
    }
}

/// Moves focus strictly into the inner WebView2 controller (`MoveFocus(PROGRAMMATIC)`)
/// without disturbing window Z-order or stealing foreground from external apps.
pub fn ensure_osd_webview_controller_focus(app: &AppHandle) {
    if let Some(osd_win) = app.get_webview_window(PLAYER_OSD_WINDOW_LABEL) {
        if osd_win.is_focused().unwrap_or(false) {
            let _ = osd_win.with_webview(|wv| {
                #[cfg(target_os = "windows")]
                unsafe {
                    let _ = wv.controller().MoveFocus(Default::default());
                }
            });
        }
    }
}

/// Creates or reuses the dedicated frameless transparent Tauri `player-osd` WebviewWindow
/// pointing to `index.html?window=player`, installing the main-thread frameless Win32 subclass,
/// physical bounds sync, focus chrome stripping, and close cleanup.
pub fn open_or_reuse_osd_window(
    app: &AppHandle,
    _title: &str,
    always_fullscreen: bool,
    active_mpv_hwnd: Arc<AtomicIsize>,
    closing_guard: Arc<AtomicBool>,
) -> AppResult<(WebviewWindow, isize)> {
    if let Some(existing) = app.get_webview_window(PLAYER_OSD_WINDOW_LABEL) {
        let hwnd = extract_hwnd_isize(&existing).unwrap_or(0);
        let _ = app.run_on_main_thread(move || {
            install_osd_frameless_subclass_on_ui_thread(hwnd);
        });
        let _ = existing.set_skip_taskbar(false);
        let _ = existing.set_title("Embyv");
        let _ = existing.set_fullscreen(always_fullscreen);
        let _ = existing.show();
        let _ = existing.set_focus();
        ensure_osd_appwindow_style(hwnd);
        clear_osd_redirection_surface(hwnd);
        let _ = app.run_on_main_thread(move || {
            install_osd_frameless_subclass_on_ui_thread(hwnd);
        });
        return Ok((existing, hwnd));
    }

    let osd_win = WebviewWindowBuilder::new(
        app,
        PLAYER_OSD_WINDOW_LABEL,
        WebviewUrl::App("index.html?window=player".into()),
    )
    .title("Embyv")
    .inner_size(1280.0, 720.0)
    .min_inner_size(960.0, 540.0)
    .center()
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .skip_taskbar(false)
    .focused(true)
    .visible(true)
    .build()
    .map_err(|e| AppError::Internal(format!("无法创建内置 OSD 播放窗口: {e}")))?;

    let osd_hwnd = extract_hwnd_isize(&osd_win).unwrap_or(0);
    ensure_osd_appwindow_style(osd_hwnd);
    clear_osd_redirection_surface(osd_hwnd);
    let _ = app.run_on_main_thread(move || {
        install_osd_frameless_subclass_on_ui_thread(osd_hwnd);
    });

    if always_fullscreen {
        let _ = osd_win.set_fullscreen(true);
        let _ = app.run_on_main_thread(move || {
            install_osd_frameless_subclass_on_ui_thread(osd_hwnd);
        });
    }

    let app_for_events = app.clone();

    osd_win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) => {
            // Skip redundant mpv syncing during custom 120Hz drag; sync programmatic moves only
            if !OSD_IN_SIZEMOVE.load(Ordering::SeqCst) {
                let mpv_hwnd = active_mpv_hwnd.load(Ordering::SeqCst);
                if mpv_hwnd != 0 && osd_hwnd != 0 {
                    sync_mpv_bounds_to_osd(osd_hwnd, mpv_hwnd);
                }
            }
        }
        WindowEvent::Resized(_) => {
            if osd_hwnd != 0 {
                install_osd_frameless_subclass_on_ui_thread(osd_hwnd);
            }
            if !OSD_IN_SIZEMOVE.load(Ordering::SeqCst) {
                let mpv_hwnd = active_mpv_hwnd.load(Ordering::SeqCst);
                if mpv_hwnd != 0 && osd_hwnd != 0 {
                    sync_mpv_bounds_to_osd(osd_hwnd, mpv_hwnd);
                }
            }
        }
        WindowEvent::Focused(focused) => {
            if osd_hwnd != 0 {
                install_osd_frameless_subclass_on_ui_thread(osd_hwnd);
            }
            if *focused {
                let app_for_focus = app_for_events.clone();
                let mpv_hwnd = active_mpv_hwnd.load(Ordering::SeqCst);
                if mpv_hwnd != 0 && osd_hwnd != 0 {
                    sync_mpv_bounds_to_osd(osd_hwnd, mpv_hwnd);
                }
                let active_mpv = active_mpv_hwnd.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                    ensure_osd_webview_controller_focus(&app_for_focus);
                    for delay_ms in [40_u64, 120_u64] {
                        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                        clear_osd_redirection_surface(osd_hwnd);
                        let h = active_mpv.load(Ordering::SeqCst);
                        if h != 0 {
                            sync_mpv_bounds_to_osd(osd_hwnd, h);
                        }
                    }
                });
            }
        }
        WindowEvent::Destroyed => {
            OSD_IN_SIZEMOVE.store(false, Ordering::SeqCst);
            OSD_CUSTOM_DRAG_ACTIVE.store(false, Ordering::SeqCst);
            if !closing_guard.load(Ordering::SeqCst) {
                let app_clone = app_for_events.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = app_clone.try_state::<AppState>() {
                        let _ = state.mpv.stop_active(&app_clone, &state).await;
                    }
                });
            }
        }
        _ => {}
    });

    Ok((osd_win, osd_hwnd))
}
