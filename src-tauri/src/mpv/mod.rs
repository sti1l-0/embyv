//! Built-in OSD `mpv` process & Windows Named Pipe JSON IPC engine (`src-tauri/src/mpv/`).
//! Renders hardware-accelerated video via Win32 Owned Overlay Pair while loading `--config-dir=<portable_config>`.
//! Owner: `mpv-emby-spec`.

pub mod commands;
pub mod ipc;
pub mod models;
pub mod portable;
pub mod progress;
pub mod win32;

use std::{
    collections::HashMap,
    path::Path,
    process::Stdio,
    sync::{
        atomic::{AtomicBool, AtomicIsize, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tokio::{
    io::AsyncReadExt,
    process::Command as TokioCommand,
    sync::{mpsc, oneshot, Mutex, RwLock},
};
use uuid::Uuid;

use crate::{
    config::models::{AppSettings, NetworkProxyMode},
    emby::{
        models::{
            EmbyMediaStream, ExternalSubtitleTrack, PlaybackInfoRequest, PlaybackProgressPayload,
            PlaybackStoppedPayload,
        },
        EmbyState,
    },
    error::{AppError, AppResult},
    state::AppState,
};

use ipc::{MpvInboundMessage, MpvIpcClient};
use models::{
    Anime4kPreset, MpvChapterItem, MpvEndReason, MpvEndedPayload, MpvEpisodeChangedPayload,
    MpvErrorPayload, MpvPlayRequest, MpvPlayerState, MpvPlaylistEntry, MpvSessionInfo,
    MpvStatsSnapshot, MpvTrackItem, PlayerMode, SubtitleRuntimeOverrides, TrackSelection,
    VideoZoomMode, MPV_EVENT_EPISODE_CHANGED, MPV_EVENT_EPISODE_ENDED, MPV_EVENT_ERROR,
    MPV_EVENT_SESSION_STARTED, MPV_EVENT_STATE_CHANGED, MPV_EVENT_STATS_UPDATED,
    MPV_EVENT_TRACKS_CHANGED,
};
use progress::{
    has_completed_watched_threshold, map_emby_stream_to_mpv_aid, map_emby_stream_to_mpv_sid,
    map_mpv_track_to_emby_stream_index, seconds_to_ticks, ticks_to_seconds,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Extracts the native Win32 `HWND` from a Tauri `WebviewWindow`.
#[cfg(target_os = "windows")]
pub fn extract_hwnd(window: &WebviewWindow) -> Option<windows_sys::Win32::Foundation::HWND> {
    let handle = window.window_handle().ok()?;
    match handle.as_raw() {
        RawWindowHandle::Win32(win32) => {
            Some(win32.hwnd.get() as windows_sys::Win32::Foundation::HWND)
        }
        _ => None,
    }
}

struct StopSignal {
    reason: MpvEndReason,
    preempted: bool,
    done_rx: oneshot::Receiver<()>,
}

struct ActiveSessionControl {
    session_info: MpvSessionInfo,
    ipc: MpvIpcClient,
    progress_tx: mpsc::UnboundedSender<String>,
    stop_tx: Option<(oneshot::Sender<(MpvEndReason, bool)>, oneshot::Receiver<()>)>,
    osd_hwnd: isize,
}

/// Pure input parameters for constructing `mpv.exe` CLI flags (enables deterministic unit tests).
pub struct MpvCliBuildParams<'a> {
    pub player_mode: PlayerMode,
    pub portable_config_dir: &'a Path,
    pub ipc_pipe_name: &'a str,
    pub stream_url: &'a str,
    pub title: &'a str,
    pub start_seconds: f64,
    pub mapped_aid: Option<Option<i32>>,
    pub mapped_sid: Option<Option<i32>>,
    pub external_subtitles: &'a [ExternalSubtitleTrack],
    pub request_headers: &'a HashMap<String, String>,
    pub settings: &'a AppSettings,
    pub osd_bounds: Option<(i32, i32, i32, i32)>,
}

/// Builds the complete `mpv.exe` argument vector for the Built-in Custom OSD (`EmbeddedOsd`) mode.
pub fn build_mpv_cli_args(params: &MpvCliBuildParams<'_>) -> Vec<String> {
    let s = params.settings;
    let mut args = vec![
        "--config=yes".to_string(),
        format!(
            "--config-dir={}",
            params.portable_config_dir.to_string_lossy()
        ),
        format!("--input-ipc-server={}", params.ipc_pipe_name),
        format!("--force-media-title={}", params.title),
        format!("--hwdec={}", s.player.hwdec.as_mpv_str()),
        format!("--vo={}", s.player.video_output.as_mpv_str()),
        format!("--demuxer-max-bytes={}MiB", s.player.max_cache_mb.max(32)),
        format!("--cache-secs={}", s.player.max_cache_seconds.max(10)),
        format!("--volume-max={}", s.player.volume_max.clamp(100, 200)),
        format!(
            "--tls-verify={}",
            if s.network.ignore_ssl { "no" } else { "yes" }
        ),
    ];

    let gpu_choice = s.player.d3d11_gpu.trim();
    if !gpu_choice.is_empty() && !gpu_choice.eq_ignore_ascii_case("auto") {
        args.push(format!("--d3d11-adapter={gpu_choice}"));
    }

    if params.start_seconds > 0.05 {
        args.push(format!("--start={:.3}", params.start_seconds));
    }

    // HTTP headers (e.g. `X-Emby-Token: <token>`); use mpv `%len%` escaping if value contains commas
    if !params.request_headers.is_empty() {
        let mut header_entries: Vec<String> = Vec::new();
        let mut keys: Vec<&String> = params.request_headers.keys().collect();
        keys.sort();
        for k in keys {
            if let Some(v) = params.request_headers.get(k) {
                let kv = format!("{k}: {v}");
                if kv.contains(',') {
                    header_entries.push(format!("%{}%{}", kv.len(), kv));
                } else {
                    header_entries.push(kv);
                }
            }
        }
        if !header_entries.is_empty() {
            args.push(format!("--http-header-fields={}", header_entries.join(",")));
        }
    }

    // Track selection (`Some(None)` = explicitly off `关闭`, `Some(Some(id))` = track id, `None` = auto/default)
    match params.mapped_aid {
        Some(None) => args.push("--aid=no".to_string()),
        Some(Some(id)) if id > 0 => args.push(format!("--aid={id}")),
        _ => {
            let pref = s.player.preferred_audio_lang.trim();
            if !pref.is_empty() && pref != "default" && pref != "默认" {
                args.push(format!("--alang={pref}"));
            }
        }
    }

    match params.mapped_sid {
        Some(None) => args.push("--sid=no".to_string()),
        Some(Some(id)) if id > 0 => args.push(format!("--sid={id}")),
        _ => {
            let pref = s.player.preferred_sub_lang.trim();
            if pref.eq_ignore_ascii_case("off") || pref == "关闭" {
                args.push("--sid=no".to_string());
            } else if !pref.is_empty() && pref != "default" && pref != "默认" {
                args.push(format!("--slang={pref}"));
            }
        }
    }

    // External subtitle URLs via repeated `--sub-files-append` (immune to Windows `;` delimiter ambiguity)
    for sub in params.external_subtitles {
        if !sub.url.trim().is_empty() {
            args.push(format!("--sub-files-append={}", sub.url.trim()));
        }
    }

    // Proxy handling
    match s.network.proxy_mode {
        NetworkProxyMode::Direct => args.push("--http-proxy=".to_string()),
        NetworkProxyMode::Manual => {
            let p = s.network.proxy_address.trim();
            if !p.is_empty() && !p.eq_ignore_ascii_case("DIRECT") {
                args.push(format!("--http-proxy={p}"));
            }
        }
        NetworkProxyMode::System => {}
    }

    // Baseline subtitle appearance from user settings
    args.push(format!("--sub-font={}", s.subtitle.font_family));
    args.push(format!("--sub-font-size={}", s.subtitle.font_size));
    args.push(format!("--sub-pos={}", s.subtitle.position));
    args.push(format!("--sub-border-size={}", s.subtitle.outline_size));
    args.push(format!("--sub-shadow-offset={}", s.subtitle.shadow_offset));
    args.push(format!("--sub-scale={:.2}", s.subtitle.scale));
    args.push(format!(
        "--sub-bold={}",
        if s.subtitle.bold { "yes" } else { "no" }
    ));
    args.push(format!("--sub-color={}", s.subtitle.primary_color));
    args.push(format!("--sub-border-color={}", s.subtitle.outline_color));
    args.push(format!("--sub-back-color={}", s.subtitle.shadow_color));

    // Initial zoom & shader preset
    match s.player.default_zoom_mode {
        VideoZoomMode::Fit => {
            args.push("--keepaspect=yes".to_string());
            args.push("--panscan=0.0".to_string());
        }
        VideoZoomMode::Stretch => {
            args.push("--keepaspect=no".to_string());
            args.push("--panscan=0.0".to_string());
        }
        VideoZoomMode::Crop => {
            args.push("--keepaspect=yes".to_string());
            args.push("--panscan=1.0".to_string());
        }
    }

    let initial_shaders =
        portable::resolve_shader_paths(s.player.default_shader_preset, params.portable_config_dir);
    for shader in initial_shaders {
        args.push(format!("--glsl-shaders-append={shader}"));
    }

    // Built-in OSD window & OSC configuration
    match params.player_mode {
        PlayerMode::EmbeddedOsd => {
            args.push("--no-border".to_string());
            args.push("--title-bar=no".to_string());
            args.push("--title=".to_string());
            args.push("--focus-on=never".to_string());
            args.push("--force-window=immediate".to_string());
            args.push("--keep-open=yes".to_string());
            args.push("--osc=no".to_string());
            args.push("--osd-bar=no".to_string());
            args.push("--osd-level=0".to_string());
            args.push("--input-default-bindings=no".to_string());
            args.push("--input-vo-keyboard=no".to_string());
            args.push("--cursor-autohide=no".to_string());
            if let Some((x, y, w, h)) = params.osd_bounds {
                args.push(format!("--geometry={}x{}+{x}+{y}", w.max(320), h.max(180)));
            }
        }
    }

    args.push("--".to_string());
    args.push(params.stream_url.to_string());
    args
}

/// Builds the mpv IPC command batches required to apply a `VideoZoomMode`.
pub fn zoom_mode_ipc_commands(mode: VideoZoomMode) -> Vec<Vec<Value>> {
    match mode {
        VideoZoomMode::Fit => vec![
            vec![json!("set_property"), json!("keepaspect"), json!(true)],
            vec![json!("set_property"), json!("panscan"), json!(0.0)],
            vec![
                json!("set_property"),
                json!("video-aspect-override"),
                json!("-1"),
            ],
        ],
        VideoZoomMode::Stretch => vec![
            vec![json!("set_property"), json!("panscan"), json!(0.0)],
            vec![json!("set_property"), json!("keepaspect"), json!(false)],
        ],
        VideoZoomMode::Crop => vec![
            vec![json!("set_property"), json!("keepaspect"), json!(true)],
            vec![json!("set_property"), json!("panscan"), json!(1.0)],
        ],
    }
}

/// Builds the mpv IPC command batch to clear and sequentially append GLSL shaders
/// for a given `Anime4kPreset` using forward-slash absolute paths (`change-list glsl-shaders`).
pub fn shader_preset_ipc_commands(preset: Anime4kPreset, portable_dir: &Path) -> Vec<Vec<Value>> {
    let mut cmds = vec![vec![
        json!("change-list"),
        json!("glsl-shaders"),
        json!("clr"),
        json!(""),
    ]];
    if preset != Anime4kPreset::Off {
        for shader_path in portable::resolve_shader_paths(preset, portable_dir) {
            cmds.push(vec![
                json!("change-list"),
                json!("glsl-shaders"),
                json!("append"),
                json!(shader_path),
            ]);
        }
    }
    cmds
}

/// Parses mpv's `glsl-shaders` property whether returned as a JSON array or `;`-delimited string.
pub fn parse_glsl_shaders_value(val: &Value) -> Vec<String> {
    if let Some(arr) = val.as_array() {
        return arr
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();
    }
    if let Some(raw_str) = val.as_str() {
        return raw_str
            .split(';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();
    }
    Vec::new()
}

pub struct MpvState {
    active_control: Mutex<Option<ActiveSessionControl>>,
    current_state: RwLock<Option<MpvPlayerState>>,
    current_stats: RwLock<Option<MpvStatsSnapshot>>,
    active_mpv_hwnd: Arc<AtomicIsize>,
    closing_guard: Arc<AtomicBool>,
}

impl MpvState {
    pub fn new() -> Self {
        Self {
            active_control: Mutex::new(None),
            current_state: RwLock::new(None),
            current_stats: RwLock::new(None),
            active_mpv_hwnd: Arc::new(AtomicIsize::new(0)),
            closing_guard: Arc::new(AtomicBool::new(false)),
        }
    }

    pub async fn snapshot(&self) -> Option<MpvPlayerState> {
        self.current_state.read().await.clone()
    }

    pub async fn stats_snapshot(&self) -> Option<MpvStatsSnapshot> {
        self.current_stats.read().await.clone()
    }

    pub async fn has_active_session(&self) -> bool {
        self.active_control.lock().await.is_some()
    }

    pub fn current_mpv_hwnd(&self) -> isize {
        self.active_mpv_hwnd.load(Ordering::SeqCst)
    }

    /// Launches `mpv.exe` with the Win32 Owned Overlay Pair (`player-osd`),
    /// pre-seeding `current_state` before opening the OSD window so `mpv_get_state`
    /// immediately returns non-empty `itemId`/`title` for instant Danmaku auto-matching.
    pub async fn start_playback(
        &self,
        app: &AppHandle,
        app_state: &AppState,
        request: MpvPlayRequest,
    ) -> AppResult<MpvSessionInfo> {
        // 1. Detect `mpv.exe`
        let mpv_check = app_state.config.detect_mpv(None).await;
        let Some(mpv_exe_path) = mpv_check.resolved_path else {
            let msg = "未检测到 mpv.exe，请在「设置 -> mpv 内核与插件」中一键下载或手动选择 mpv.exe 路径".to_string();
            emit_mpv_error(app, None, "MPV_NOT_FOUND", &msg, None);
            return Err(AppError::MpvNotFound(msg));
        };

        // 2. Ensure `portable_config` directory & defaults are seeded
        let portable_dir = app_state.config.portable_config_dir.clone();
        if let Err(err) = portable::ensure_portable_config_seeded(&portable_dir) {
            let msg = format!("初始化 portable_config 目录失败: {err}");
            emit_mpv_error(app, None, "CONFIG_ERROR", &msg, None);
            return Err(err);
        }

        let settings = app_state.config.get_settings().await;
        let player_mode = PlayerMode::EmbeddedOsd;

        // 3. Resolve playback stream URL, headers, MediaSource streams, and external subtitles
        let resolved = self
            .resolve_playback_target(&app_state.emby, &request, settings.network.ignore_ssl)
            .await
            .map_err(|err| {
                emit_mpv_error(app, None, err.code(), &err.to_string(), None);
                err
            })?;

        // 4. Cleanly preempt any running session while keeping `player-osd` alive across episode transitions
        self.stop_internal(MpvEndReason::Stop, true).await;

        let session_id = Uuid::new_v4().simple().to_string();
        let ipc_pipe_name = format!(r"\\.\pipe\emby_mpv_{session_id}");
        let start_ticks = request.start_position_ticks.unwrap_or(0).max(0);
        let start_seconds = ticks_to_seconds(start_ticks);
        let duration_ticks = request
            .duration_ticks
            .or(resolved.run_time_ticks)
            .unwrap_or(0)
            .max(0);

        // Map Emby FFmpeg stream indices -> 1-based mpv `aid` / `sid`
        let mapped_aid: Option<Option<i32>> = match request.audio_stream_index {
            Some(idx) if idx < 0 => Some(None),
            Some(idx) => {
                let aid = map_emby_stream_to_mpv_aid(&resolved.media_streams, idx).unwrap_or(idx);
                Some(Some(aid))
            }
            None => None,
        };

        let ext_indices: Vec<i32> = resolved
            .external_subtitles
            .iter()
            .map(|s| s.stream_index)
            .collect();
        let mapped_sid: Option<Option<i32>> = match request.subtitle_stream_index {
            Some(idx) if idx < 0 => Some(None),
            Some(idx) => {
                let sid =
                    map_emby_stream_to_mpv_sid(&resolved.media_streams, &ext_indices, idx)
                        .unwrap_or(idx);
                Some(Some(sid))
            }
            None => None,
        };

        // 5. Pre-seed `current_state` & `current_stats` BEFORE opening/showing `player-osd`
        // so `PlayerOsdView` receives valid `itemId`, `title`, `subTitle`, and `durationSeconds`
        // at millisecond 0 when calling `mpv_get_state()` for instant Danmaku auto-matching!
        let initial_player_state = MpvPlayerState {
            session_id: session_id.clone(),
            player_mode,
            item_id: request.item_id.clone(),
            title: request.title.clone(),
            sub_title: request.sub_title.clone(),
            year: request.year,
            logo_url: request.logo_url.clone(),
            paused: false,
            buffering: true,
            muted: false,
            fullscreen: settings.player.always_fullscreen,
            volume: 100.0,
            speed: 1.0,
            position_seconds: start_seconds,
            duration_seconds: ticks_to_seconds(duration_ticks),
            buffered_seconds: 0.0,
            video_bitrate: 0,
            audio_bitrate: 0,
            aid: mapped_aid.flatten(),
            sid: mapped_sid.flatten(),
            secondary_sid: None,
            zoom_mode: settings.player.default_zoom_mode,
            shader_preset: settings.player.default_shader_preset,
            tracks: Vec::new(),
            chapters: Vec::new(),
            playlist_pos: Some(0),
            playlist_count: Some(1),
        };

        let initial_stats = MpvStatsSnapshot {
            file_name: extract_filename_from_url(&resolved.stream_url),
            device_id: resolved.device_id.clone(),
            media_source_id: resolved.media_source_id.clone(),
            play_session_id: resolved.play_session_id.clone(),
            file_size: resolved.file_size,
            container_format: resolved.container.clone(),
            protocol: Some(
                resolved
                    .stream_url
                    .split(':')
                    .next()
                    .unwrap_or("http")
                    .to_string(),
            ),
            total_cache_bytes: 0,
            cache_duration_seconds: 0.0,
            video_output_driver: settings.player.video_output.as_mpv_str().to_string(),
            gpu_api_context: "d3d11".to_string(),
            av_sync_diff: 0.0,
            display_fps: 60.0,
            dropped_frames: 0,
            decoder_dropped_frames: 0,
            output_width: 0,
            output_height: 0,
            pixel_format: String::new(),
            color_levels: String::new(),
            colormatrix: String::new(),
            primaries: String::new(),
            gamma_transfer: String::new(),
            hwdec_current: settings.player.hwdec.as_mpv_str().to_string(),
            video_codec: String::new(),
            video_fps: 0.0,
            video_width: 0,
            video_height: 0,
            video_bitrate: 0,
            audio_codec: String::new(),
            audio_output_driver: "wasapi".to_string(),
            audio_device: "Autoselect device".to_string(),
            ao_volume: 100.0,
            audio_channels: String::new(),
            audio_format: String::new(),
            audio_sample_rate: 0,
            audio_bitrate: 0,
            active_shaders: portable::resolve_shader_paths(
                settings.player.default_shader_preset,
                &portable_dir,
            ),
        };

        *self.current_state.write().await = Some(initial_player_state.clone());
        *self.current_stats.write().await = Some(initial_stats);

        // 6. Open or reuse frameless transparent `player-osd` WebviewWindow
        self.closing_guard.store(false, Ordering::SeqCst);
        self.active_mpv_hwnd.store(0, Ordering::SeqCst);

        let (_win, osd_hwnd) = match win32::open_or_reuse_osd_window(
            app,
            &request.title,
            settings.player.always_fullscreen,
            self.active_mpv_hwnd.clone(),
            self.closing_guard.clone(),
        ) {
            Ok(pair) => pair,
            Err(err) => {
                *self.current_state.write().await = None;
                *self.current_stats.write().await = None;
                return Err(err);
            }
        };
        let osd_bounds = win32::get_window_physical_bounds(osd_hwnd);
        // Transfer foreground & WebView2 focus from `main` to `player-osd` BEFORE hiding `main`
        // so Windows `SetForegroundWindow` ownership transfers cleanly without interruption.
        win32::focus_osd_window_if_app_active(app, osd_hwnd, 0, true);
        let _ = app.emit(MPV_EVENT_STATE_CHANGED, &initial_player_state);

        let mut main_was_hidden = false;
        if settings.player.hide_main_on_play {
            if let Some(main_win) = app.get_webview_window("main") {
                if main_win.is_visible().unwrap_or(true) && main_win.hide().is_ok() {
                    main_was_hidden = true;
                }
            }
            win32::focus_osd_window_if_app_active(app, osd_hwnd, 0, true);
        }

        // 7. Build CLI arguments and spawn `mpv.exe` without console window flash
        let cli_args = build_mpv_cli_args(&MpvCliBuildParams {
            player_mode,
            portable_config_dir: &portable_dir,
            ipc_pipe_name: &ipc_pipe_name,
            stream_url: &resolved.stream_url,
            title: &request.title,
            start_seconds,
            mapped_aid,
            mapped_sid,
            external_subtitles: &resolved.external_subtitles,
            request_headers: &resolved.request_headers,
            settings: &settings,
            osd_bounds,
        });

        let mut cmd = TokioCommand::new(&mpv_exe_path);
        cmd.args(&cli_args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(err) => {
                self.cleanup_windows_on_fail(app, osd_hwnd, main_was_hidden).await;
                let msg = format!("启动 mpv.exe 失败 ({mpv_exe_path}): {err}");
                emit_mpv_error(app, Some(&session_id), "MPV_IPC_ERROR", &msg, None);
                return Err(AppError::MpvIpc(msg));
            }
        };

        let pid = child.id();

        // 8. Connect Windows Named Pipe JSON IPC
        let (ipc_client, event_rx) =
            match MpvIpcClient::connect(&ipc_pipe_name, Duration::from_secs(6)).await {
                Ok(pair) => pair,
                Err(err) => {
                    let raw_stderr = read_child_stderr_snippet(&mut child).await;
                    let _ = child.kill().await;
                    self.cleanup_windows_on_fail(app, osd_hwnd, main_was_hidden).await;
                    emit_mpv_error(
                        app,
                        Some(&session_id),
                        "MPV_IPC_ERROR",
                        &err.to_string(),
                        raw_stderr,
                    );
                    return Err(err);
                }
            };

        // 9. Retrieve `window-id` via IPC and bind Win32 Owner (`GWLP_HWNDPARENT`)
        let mut resolved_mpv_hwnd: isize = 0;
        for _ in 0..25 {
            if let Ok(val) = ipc_client.get_property("window-id").await {
                if let Some(id) = val.as_i64().filter(|&id| id > 0) {
                    resolved_mpv_hwnd = id as isize;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
        if resolved_mpv_hwnd != 0 {
            self.active_mpv_hwnd
                .store(resolved_mpv_hwnd, Ordering::SeqCst);
            if osd_hwnd != 0 {
                win32::bind_osd_to_mpv_hwnd(osd_hwnd, resolved_mpv_hwnd);
                let _ = app.run_on_main_thread(move || {
                    win32::install_osd_frameless_subclass_on_ui_thread(osd_hwnd);
                    win32::sync_mpv_bounds_to_osd(osd_hwnd, resolved_mpv_hwnd);
                });
                win32::focus_osd_window_if_app_active(app, osd_hwnd, resolved_mpv_hwnd, true);
                let app_for_focus = app.clone();
                let active_mpv_for_focus = self.active_mpv_hwnd.clone();
                tokio::spawn(async move {
                    // Polite WebView2 controller MoveFocus settle passes for cold WebView2 init
                    for delay_ms in [80_u64, 220_u64, 500_u64] {
                        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                        let h = active_mpv_for_focus.load(Ordering::SeqCst);
                        win32::focus_osd_window_if_app_active(&app_for_focus, osd_hwnd, h, true);
                    }
                });
            }
        }

        let _ = ipc_client.register_standard_observers();

        // Deterministically apply configured default Anime4K shader chain over IPC on startup
        if settings.player.default_shader_preset != Anime4kPreset::Off {
            for shader_cmd in
                shader_preset_ipc_commands(settings.player.default_shader_preset, &portable_dir)
            {
                let _ = ipc_client.command(shader_cmd).await;
            }
        }

        // Apply secondary subtitle index if requested
        if let Some(sec_idx) = request.secondary_subtitle_stream_index {
            if sec_idx < 0 {
                let _ = ipc_client.set_property("secondary-sid", json!("no")).await;
            } else if let Some(sec_sid) =
                map_emby_stream_to_mpv_sid(&resolved.media_streams, &ext_indices, sec_idx)
            {
                let _ = ipc_client
                    .set_property("secondary-sid", json!(sec_sid))
                    .await;
            }
        }

        let session_info = MpvSessionInfo {
            session_id: session_id.clone(),
            player_mode,
            ipc_pipe_name: ipc_pipe_name.clone(),
            portable_config_dir: portable_dir.to_string_lossy().to_string(),
            mpv_executable: mpv_exe_path,
            pid,
            item_id: request.item_id.clone(),
            media_source_id: resolved.media_source_id.clone(),
            play_session_id: resolved.play_session_id.clone(),
            title: request.title.clone(),
            sub_title: request.sub_title.clone(),
            year: request.year,
            logo_url: request.logo_url.clone(),
        };

        let (progress_tx, progress_rx) = mpsc::unbounded_channel::<String>();
        let (stop_tx, stop_rx) = oneshot::channel::<(MpvEndReason, bool)>();
        let (done_tx, done_rx) = oneshot::channel::<()>();

        {
            let mut guard = self.active_control.lock().await;
            *guard = Some(ActiveSessionControl {
                session_info: session_info.clone(),
                ipc: ipc_client.clone(),
                progress_tx,
                stop_tx: Some((stop_tx, done_rx)),
                osd_hwnd,
            });
        }

        let _ = app.emit(MPV_EVENT_SESSION_STARTED, &session_info);
        let _ = app.emit(MPV_EVENT_STATE_CHANGED, &initial_player_state);

        let pending_queue_entries = extract_subsequent_playlist_entries(
            &request.playlist_queue,
            request.initial_playlist_index,
            &request.item_id,
            settings.player.series_load_count,
        );

        let initial_slot = PlaylistSlotMeta {
            item_id: request.item_id.clone(),
            media_source_id: resolved.media_source_id.clone(),
            play_session_id: resolved.play_session_id.clone(),
            title: request.title.clone(),
            sub_title: request.sub_title.clone(),
            year: request.year,
            logo_url: request.logo_url.clone(),
            stream_url: resolved.stream_url.clone(),
            delivery_method: resolved.delivery_method.clone(),
            media_streams: resolved.media_streams.clone(),
            external_subtitles: resolved.external_subtitles.clone(),
            start_ticks,
            duration_ticks: Some(duration_ticks).filter(|&d| d > 0),
            file_size: resolved.file_size,
            container: resolved.container.clone(),
        };

        // 10. Spawn background supervisor for IPC events, playlist switchover, 10s Emby progress, and teardown
        let sup_ctx = SupervisorContext {
            app: app.clone(),
            mpv_state: app_state.mpv.clone(),
            emby_state: app_state.emby.clone(),
            settings_snapshot: settings.clone(),
            session_info: session_info.clone(),
            ipc: ipc_client,
            event_rx,
            progress_rx,
            stop_rx,
            done_tx,
            child,
            initial_slot,
            pending_queue_entries,
            series_id: request.series_id.clone(),
            season_id: request.season_id.clone(),
            next_episode_item_id: request.next_episode_item_id.clone(),
            osd_hwnd,
            main_was_hidden,
        };
        tokio::spawn(run_session_supervisor(sup_ctx));

        Ok(session_info)
    }

    /// Stops any active `mpv` session, reports `Sessions/Playing/Stopped`, and closes OSD windows.
    pub async fn stop_active(&self, _app: &AppHandle, _app_state: &AppState) -> AppResult<()> {
        self.stop_internal(MpvEndReason::Stop, false).await;
        Ok(())
    }

    async fn stop_internal(&self, reason: MpvEndReason, preempted: bool) {
        let stop_signal = {
            let mut guard = self.active_control.lock().await;
            if let Some(ctrl) = guard.as_mut() {
                let _ = ctrl.ipc.send_nowait(vec![json!("quit")]);
                ctrl.stop_tx.take().map(|(tx, done_rx)| StopSignal {
                    reason,
                    preempted,
                    done_rx,
                }
                .send_with(tx))
            } else {
                None
            }
        };

        if let Some(done_rx) = stop_signal {
            let _ = tokio::time::timeout(Duration::from_millis(1500), done_rx).await;
        }
    }

    pub fn active_mpv_hwnd_val(&self) -> isize {
        self.active_mpv_hwnd.load(Ordering::SeqCst)
    }

    pub async fn is_paused(&self) -> bool {
        self.current_state
            .read()
            .await
            .as_ref()
            .map(|s| s.paused)
            .unwrap_or(false)
    }

    pub async fn set_pause(&self, app: &AppHandle, paused: bool) -> AppResult<()> {
        let (ipc, progress_tx) = self.require_ipc_and_progress().await?;
        ipc.set_property("pause", json!(paused)).await?;
        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                st.paused = paused;
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }
        let _ = progress_tx.send(if paused { "Pause" } else { "Unpause" }.to_string());
        Ok(())
    }

    pub async fn toggle_pause(&self, app: &AppHandle) -> AppResult<bool> {
        let cur_paused = self
            .current_state
            .read()
            .await
            .as_ref()
            .map(|s| s.paused)
            .unwrap_or(false);
        let next = !cur_paused;
        self.set_pause(app, next).await?;
        Ok(next)
    }

    pub async fn seek(&self, app: &AppHandle, seconds: f64, relative: bool) -> AppResult<()> {
        let (ipc, progress_tx) = self.require_ipc_and_progress().await?;
        let mode = if relative { "relative" } else { "absolute" };
        let _ = ipc
            .command(vec![json!("seek"), json!(seconds), json!(mode), json!("exact")])
            .await?;

        if let Ok(pos_val) = ipc.get_property("time-pos").await {
            if let Some(pos) = pos_val.as_f64() {
                let mut state_guard = self.current_state.write().await;
                if let Some(st) = state_guard.as_mut() {
                    st.position_seconds = pos.max(0.0);
                    let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
                }
            }
        }
        let _ = progress_tx.send("TimeUpdate".to_string());
        Ok(())
    }

    pub async fn set_volume(
        &self,
        app: &AppHandle,
        volume: f64,
        muted: Option<bool>,
        max_volume: f64,
    ) -> AppResult<()> {
        let (ipc, progress_tx) = self.require_ipc_and_progress().await?;
        let upper = max_volume.clamp(100.0, 200.0);
        let clamped_vol = volume.clamp(0.0, upper);
        ipc.set_property("volume", json!(clamped_vol)).await?;
        if let Some(m) = muted {
            ipc.set_property("mute", json!(m)).await?;
        }
        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                st.volume = clamped_vol;
                if let Some(m) = muted {
                    st.muted = m;
                }
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }
        let _ = progress_tx.send("VolumeChange".to_string());
        Ok(())
    }

    pub async fn set_volume_max(&self, app: &AppHandle, volume_max: u32) {
        let upper = (volume_max.clamp(100, 200)) as f64;
        let Ok((ipc, progress_tx)) = self.require_ipc_and_progress().await else {
            return;
        };
        let _ = ipc.set_property("volume-max", json!(upper)).await;
        let current_vol = self
            .current_state
            .read()
            .await
            .as_ref()
            .map(|s| s.volume)
            .unwrap_or(100.0);
        if current_vol > upper {
            let _ = ipc.set_property("volume", json!(upper)).await;
            {
                let mut state_guard = self.current_state.write().await;
                if let Some(st) = state_guard.as_mut() {
                    st.volume = upper;
                    let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
                }
            }
            let _ = progress_tx.send("VolumeChange".to_string());
        }
    }

    pub async fn set_speed(&self, app: &AppHandle, speed: f64) -> AppResult<()> {
        let ipc = self.require_ipc().await?;
        let clamped = speed.clamp(0.25, 4.0);
        ipc.set_property("speed", json!(clamped)).await?;
        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                st.speed = clamped;
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }
        Ok(())
    }

    pub async fn set_tracks(
        &self,
        app: &AppHandle,
        audio: Option<TrackSelection>,
        subtitle: Option<TrackSelection>,
        secondary_subtitle: Option<TrackSelection>,
    ) -> AppResult<()> {
        let (ipc, progress_tx) = self.require_ipc_and_progress().await?;

        if let Some(ref sel) = audio {
            ipc.set_property("aid", track_selection_to_json(sel))
                .await?;
            let _ = progress_tx.send("AudioTrackChange".to_string());
        }
        if let Some(ref sel) = subtitle {
            ipc.set_property("sid", track_selection_to_json(sel))
                .await?;
            let _ = progress_tx.send("SubtitleTrackChange".to_string());
        }
        if let Some(ref sel) = secondary_subtitle {
            ipc.set_property("secondary-sid", track_selection_to_json(sel))
                .await?;
        }

        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                if let Some(sel) = audio {
                    st.aid = track_selection_to_opt_id(&sel);
                }
                if let Some(sel) = subtitle {
                    st.sid = track_selection_to_opt_id(&sel);
                }
                if let Some(sel) = secondary_subtitle {
                    st.secondary_sid = track_selection_to_opt_id(&sel);
                }
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }
        Ok(())
    }

    pub async fn set_zoom_mode(&self, app: &AppHandle, mode: VideoZoomMode) -> AppResult<()> {
        let ipc = self.require_ipc().await?;
        for cmd in zoom_mode_ipc_commands(mode) {
            let _ = ipc.command(cmd).await?;
        }
        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                st.zoom_mode = mode;
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }
        Ok(())
    }

    pub async fn set_shader_preset(
        &self,
        app: &AppHandle,
        portable_dir: &Path,
        preset: Anime4kPreset,
    ) -> AppResult<()> {
        let ipc = self.require_ipc().await?;
        for cmd in shader_preset_ipc_commands(preset, portable_dir) {
            let _ = ipc.command(cmd).await?;
        }

        // Verify live `glsl-shaders` list directly from mpv
        let verified_shaders = match ipc.get_property("glsl-shaders").await {
            Ok(val) => {
                let parsed = parse_glsl_shaders_value(&val);
                if parsed.is_empty() && preset != Anime4kPreset::Off {
                    portable::resolve_shader_paths(preset, portable_dir)
                } else {
                    parsed
                }
            }
            Err(_) => portable::resolve_shader_paths(preset, portable_dir),
        };

        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                st.shader_preset = preset;
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }
        {
            let mut stats_guard = self.current_stats.write().await;
            if let Some(stats) = stats_guard.as_mut() {
                stats.active_shaders = verified_shaders;
                let _ = app.emit(MPV_EVENT_STATS_UPDATED, &*stats);
            }
        }
        Ok(())
    }

    pub async fn set_subtitle_style(
        &self,
        overrides: SubtitleRuntimeOverrides,
    ) -> AppResult<()> {
        let ipc = self.require_ipc().await?;
        if let Some(font) = overrides.font_family {
            ipc.set_property("sub-font", json!(font)).await?;
        }
        if let Some(delay) = overrides.delay_seconds {
            ipc.set_property("sub-delay", json!(delay)).await?;
        }
        if let Some(sec_delay) = overrides.secondary_delay_seconds {
            let _ = ipc
                .set_property("secondary-sub-delay", json!(sec_delay))
                .await;
        }
        if let Some(size) = overrides.font_size {
            ipc.set_property("sub-font-size", json!(size)).await?;
        }
        if let Some(pos) = overrides.position {
            ipc.set_property("sub-pos", json!(pos)).await?;
        }
        if let Some(sec_pos) = overrides.secondary_position {
            let _ = ipc
                .set_property("secondary-sub-pos", json!(sec_pos))
                .await;
        }
        if let Some(outline) = overrides.outline_size {
            ipc.set_property("sub-border-size", json!(outline)).await?;
        }
        if let Some(scale) = overrides.scale {
            ipc.set_property("sub-scale", json!(scale)).await?;
        }
        if let Some(strip) = overrides.ass_override_strip {
            let mode = if strip { "strip" } else { "yes" };
            ipc.set_property("sub-ass-override", json!(mode)).await?;
        }
        Ok(())
    }

    pub async fn toggle_fullscreen(&self, app: &AppHandle) -> AppResult<bool> {
        let osd_hwnd = {
            let guard = self.active_control.lock().await;
            let ctrl = guard
                .as_ref()
                .ok_or_else(|| AppError::MpvIpc("当前没有正在运行的播放会话".to_string()))?;
            ctrl.osd_hwnd
        };

        let target_win = app
            .get_webview_window(win32::PLAYER_OSD_WINDOW_LABEL)
            .or_else(|| app.get_webview_window("main"))
            .ok_or_else(|| AppError::Internal("未找到播放器窗口".to_string()))?;
        let cur = target_win.is_fullscreen().unwrap_or(false);
        let next_fs = !cur;
        let _ = target_win.set_fullscreen(next_fs);

        let mpv_hwnd = self.active_mpv_hwnd.load(Ordering::SeqCst);
        if osd_hwnd != 0 {
            let active_mpv_ui = self.active_mpv_hwnd.clone();
            let _ = app.run_on_main_thread(move || {
                win32::install_osd_frameless_subclass_on_ui_thread(osd_hwnd);
                win32::clear_osd_redirection_surface(osd_hwnd);
                let h = active_mpv_ui.load(Ordering::SeqCst);
                if h != 0 {
                    win32::sync_mpv_bounds_to_osd(osd_hwnd, h);
                }
            });
            if mpv_hwnd != 0 {
                win32::clear_osd_redirection_surface(osd_hwnd);
                win32::sync_mpv_bounds_to_osd(osd_hwnd, mpv_hwnd);
            }
            win32::focus_osd_window_if_app_active(app, osd_hwnd, mpv_hwnd, true);
            let active_mpv = self.active_mpv_hwnd.clone();
            let app_for_fs = app.clone();
            tokio::spawn(async move {
                for delay_ms in [40_u64, 120_u64, 240_u64] {
                    tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                    win32::clear_osd_redirection_surface(osd_hwnd);
                    let h = active_mpv.load(Ordering::SeqCst);
                    if h != 0 {
                        win32::sync_mpv_bounds_to_osd(osd_hwnd, h);
                    }
                    win32::focus_osd_window_if_app_active(&app_for_fs, osd_hwnd, h, true);
                }
            });
        }

        {
            let mut state_guard = self.current_state.write().await;
            if let Some(st) = state_guard.as_mut() {
                st.fullscreen = next_fs;
                let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
            }
        }

        Ok(next_fs)
    }

    /// Politely brings `player-osd` to foreground and moves keyboard focus into its WebView2
    /// controller on the UI thread (used on cold frontend mount and from "聚焦窗口" button).
    pub async fn focus_osd(&self, app: &AppHandle) -> AppResult<()> {
        let osd_hwnd = {
            let guard = self.active_control.lock().await;
            guard.as_ref().map(|c| c.osd_hwnd).unwrap_or(0)
        };
        let resolved_osd_hwnd = if osd_hwnd != 0 {
            osd_hwnd
        } else {
            app.get_webview_window(win32::PLAYER_OSD_WINDOW_LABEL)
                .and_then(|w| win32::extract_hwnd_isize(&w))
                .unwrap_or(0)
        };
        if resolved_osd_hwnd != 0 {
            let mpv_hwnd = self.active_mpv_hwnd.load(Ordering::SeqCst);
            win32::focus_osd_window_if_app_active(app, resolved_osd_hwnd, mpv_hwnd, true);
        }
        Ok(())
    }

    /// Refreshes one-shot diagnostic properties from mpv and returns `MpvStatsSnapshot` (`62_player_stats.png`).
    pub async fn query_fresh_stats(&self, app: &AppHandle) -> AppResult<Option<MpvStatsSnapshot>> {
        let maybe_ipc = {
            let guard = self.active_control.lock().await;
            guard.as_ref().map(|c| c.ipc.clone())
        };
        let Some(ipc) = maybe_ipc else {
            return Ok(self.current_stats.read().await.clone());
        };

        refresh_stats_via_ipc(&ipc, &self.current_stats).await;
        let snap = self.current_stats.read().await.clone();
        if let Some(ref s) = snap {
            let _ = app.emit(MPV_EVENT_STATS_UPDATED, s);
        }
        Ok(snap)
    }

    pub async fn raw_command(&self, args: Vec<Value>) -> AppResult<Value> {
        let ipc = self.require_ipc().await?;
        ipc.command(args).await
    }

    async fn require_ipc(&self) -> AppResult<MpvIpcClient> {
        let guard = self.active_control.lock().await;
        guard
            .as_ref()
            .map(|c| c.ipc.clone())
            .ok_or_else(|| AppError::MpvIpc("当前没有正在运行的 mpv 会话".to_string()))
    }

    async fn require_ipc_and_progress(
        &self,
    ) -> AppResult<(MpvIpcClient, mpsc::UnboundedSender<String>)> {
        let guard = self.active_control.lock().await;
        let ctrl = guard
            .as_ref()
            .ok_or_else(|| AppError::MpvIpc("当前没有正在运行的 mpv 会话".to_string()))?;
        Ok((ctrl.ipc.clone(), ctrl.progress_tx.clone()))
    }

    async fn cleanup_windows_on_fail(
        &self,
        app: &AppHandle,
        osd_hwnd: isize,
        #[allow(dead_code)]
    main_was_hidden: bool,
    ) {
        *self.current_state.write().await = None;
        *self.current_stats.write().await = None;
        self.closing_guard.store(true, Ordering::SeqCst);
        self.active_mpv_hwnd.store(0, Ordering::SeqCst);
        win32::detach_osd_owner(osd_hwnd);
        // Restore & focus main window BEFORE closing player-osd so our process retains foreground rights
        let _ = main_was_hidden;
        win32::restore_and_focus_main_window(app);
        if let Some(osd_win) = app.get_webview_window(win32::PLAYER_OSD_WINDOW_LABEL) {
            let _ = osd_win.close();
        }
    }

    async fn resolve_playback_target(
        &self,
        emby: &EmbyState,
        request: &MpvPlayRequest,
        ignore_ssl: bool,
    ) -> AppResult<ResolvedTarget> {
        let active_server = emby.get_active_server().await;
        let device_id = active_server
            .as_ref()
            .map(|s| s.device_id.clone())
            .unwrap_or_else(|| "local-mpv-device".to_string());

        // Direct / pre-resolved URL fast-path
        if let Some(ref direct_url) = request.stream_url {
            if !direct_url.trim().is_empty() {
                let mut headers = request.request_headers.clone();
                if let Some(ref srv) = active_server {
                    if !srv.access_token.is_empty() && !headers.contains_key("X-Emby-Token") {
                        headers.insert("X-Emby-Token".to_string(), srv.access_token.clone());
                    }
                }
                let delivery = if direct_url.contains(".m3u8") {
                    "Transcode".to_string()
                } else {
                    "DirectPlay".to_string()
                };
                return Ok(ResolvedTarget {
                    stream_url: direct_url.trim().to_string(),
                    media_source_id: if request.media_source_id.is_empty() {
                        request.item_id.clone()
                    } else {
                        request.media_source_id.clone()
                    },
                    play_session_id: request
                        .play_session_id
                        .clone()
                        .unwrap_or_else(|| Uuid::new_v4().simple().to_string()),
                    delivery_method: delivery,
                    request_headers: headers,
                    external_subtitles: request.external_subtitles.clone(),
                    media_streams: Vec::new(),
                    run_time_ticks: request.duration_ticks,
                    file_size: None,
                    container: None,
                    device_id,
                });
            }
        }

        // Negotiate with Emby via `EmbyState::resolve_playback_source`
        let pb_req = PlaybackInfoRequest {
            item_id: request.item_id.clone(),
            media_source_id: if request.media_source_id.trim().is_empty() {
                None
            } else {
                Some(request.media_source_id.clone())
            },
            audio_stream_index: request.audio_stream_index.filter(|&i| i >= 0),
            subtitle_stream_index: request.subtitle_stream_index.filter(|&i| i >= 0),
            start_time_ticks: request.start_position_ticks,
            max_streaming_bitrate: None,
            force_direct_play: None,
        };

        let source = emby.resolve_playback_source(pb_req, ignore_ssl).await?;
        let mut headers = source.request_headers;
        for (k, v) in &request.request_headers {
            headers.insert(k.clone(), v.clone());
        }
        if let Some(ref srv) = active_server {
            if !srv.access_token.is_empty() && !headers.contains_key("X-Emby-Token") {
                headers.insert("X-Emby-Token".to_string(), srv.access_token.clone());
            }
        }

        let mut ext_subs = source.external_subtitles;
        for extra in &request.external_subtitles {
            if !ext_subs.iter().any(|s| s.url == extra.url) {
                ext_subs.push(extra.clone());
            }
        }

        Ok(ResolvedTarget {
            stream_url: source.stream_url,
            media_source_id: source.media_source.id,
            play_session_id: source.play_session_id,
            delivery_method: source.delivery_method,
            request_headers: headers,
            external_subtitles: ext_subs,
            media_streams: source.media_source.media_streams,
            run_time_ticks: source.media_source.run_time_ticks.or(request.duration_ticks),
            file_size: source.media_source.size,
            container: source.media_source.container,
            device_id,
        })
    }
}

impl Default for MpvState {
    fn default() -> Self {
        Self::new()
    }
}

impl StopSignal {
    fn send_with(
        self,
        tx: oneshot::Sender<(MpvEndReason, bool)>,
    ) -> oneshot::Receiver<()> {
        let _ = tx.send((self.reason, self.preempted));
        self.done_rx
    }
}

struct ResolvedTarget {
    stream_url: String,
    media_source_id: String,
    play_session_id: String,
    delivery_method: String,
    request_headers: HashMap<String, String>,
    external_subtitles: Vec<ExternalSubtitleTrack>,
    media_streams: Vec<EmbyMediaStream>,
    run_time_ticks: Option<i64>,
    file_size: Option<u64>,
    container: Option<String>,
    device_id: String,
}

#[derive(Debug, Clone)]
pub struct PlaylistSlotMeta {
    pub item_id: String,
    pub media_source_id: String,
    pub play_session_id: String,
    pub title: String,
    pub sub_title: Option<String>,
    pub year: Option<u32>,
    pub logo_url: Option<String>,
    pub stream_url: String,
    pub delivery_method: String,
    pub media_streams: Vec<EmbyMediaStream>,
    pub external_subtitles: Vec<ExternalSubtitleTrack>,
    pub start_ticks: i64,
    pub duration_ticks: Option<i64>,
    pub file_size: Option<u64>,
    pub container: Option<String>,
}

/// Slices up to `(max_load_count - 1)` episodes following the starting episode from `queue`.
pub fn extract_subsequent_playlist_entries(
    queue: &[MpvPlaylistEntry],
    initial_playlist_index: Option<u32>,
    primary_item_id: &str,
    max_load_count: u32,
) -> Vec<MpvPlaylistEntry> {
    let max_total = max_load_count.clamp(1, 30) as usize;
    if queue.is_empty() || max_total <= 1 {
        return Vec::new();
    }

    let start_idx = match initial_playlist_index {
        Some(idx) if (idx as usize) < queue.len() => idx as usize,
        _ => queue
            .iter()
            .position(|e| e.item_id == primary_item_id)
            .unwrap_or(0),
    };

    queue
        .iter()
        .skip(start_idx + 1)
        .take(max_total.saturating_sub(1))
        .cloned()
        .collect()
}

/// Parses `S{season}E{episode}` markers from subtitles such as `"S2E12 - 集名"` or `"S01E03"`.
pub fn parse_season_episode_numbers(text: &str) -> (Option<u32>, Option<u32>) {
    let upper = text.to_ascii_uppercase();
    let bytes = upper.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'S' {
            let s_start = i + 1;
            let mut s_end = s_start;
            while s_end < bytes.len() && bytes[s_end].is_ascii_digit() {
                s_end += 1;
            }
            if s_end > s_start && s_end < bytes.len() && bytes[s_end] == b'E' {
                let e_start = s_end + 1;
                let mut e_end = e_start;
                while e_end < bytes.len() && bytes[e_end].is_ascii_digit() {
                    e_end += 1;
                }
                if e_end > e_start {
                    let season = upper[s_start..s_end].parse::<u32>().ok();
                    let episode = upper[e_start..e_end].parse::<u32>().ok();
                    return (season, episode);
                }
            }
        }
        i += 1;
    }
    (None, None)
}

struct SupervisorContext {
    app: AppHandle,
    mpv_state: Arc<MpvState>,
    emby_state: Arc<EmbyState>,
    settings_snapshot: AppSettings,
    session_info: MpvSessionInfo,
    ipc: MpvIpcClient,
    event_rx: mpsc::UnboundedReceiver<MpvInboundMessage>,
    progress_rx: mpsc::UnboundedReceiver<String>,
    stop_rx: oneshot::Receiver<(MpvEndReason, bool)>,
    done_tx: oneshot::Sender<()>,
    child: tokio::process::Child,
    initial_slot: PlaylistSlotMeta,
    pending_queue_entries: Vec<MpvPlaylistEntry>,
    series_id: Option<String>,
    season_id: Option<String>,
    next_episode_item_id: Option<String>,
    osd_hwnd: isize,
    #[allow(dead_code)]
    main_was_hidden: bool,
}

async fn run_session_supervisor(mut ctx: SupervisorContext) {
    let ignore_ssl = ctx.settings_snapshot.network.ignore_ssl;
    let watched_threshold_percent = ctx.settings_snapshot.player.watched_threshold_percent;

    let playlist_slots: Arc<RwLock<Vec<PlaylistSlotMeta>>> =
        Arc::new(RwLock::new(vec![ctx.initial_slot.clone()]));
    let mut active_idx: usize = 0;
    let mut active_slot: PlaylistSlotMeta = ctx.initial_slot.clone();

    let mut last_valid_ticks: i64 = active_slot.start_ticks.max(0);
    let mut known_duration_ticks: i64 = active_slot.duration_ticks.unwrap_or(0).max(0);
    let mut reported_playing = false;
    let mut reported_stopped_for_slot = false;
    let mut outgoing_slot_eof = false;
    let mut premount_started = false;
    let mut preempted = false;
    let session_started_at = Instant::now();
    let mut last_ui_emit = Instant::now() - Duration::from_secs(1);
    let mut last_stats_emit = Instant::now() - Duration::from_secs(2);

    let mut progress_interval = tokio::time::interval(Duration::from_secs(10));
    progress_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    // Consume immediate initial tick
    progress_interval.tick().await;

    let end_reason = loop {
        tokio::select! {
            biased;

            stop_msg = &mut ctx.stop_rx => {
                if let Ok((reason, is_preempted)) = stop_msg {
                    preempted = is_preempted;
                    break reason;
                } else {
                    break MpvEndReason::Stop;
                }
            }

            maybe_inbound = ctx.event_rx.recv() => {
                let Some(inbound) = maybe_inbound else {
                    // Named pipe closed (mpv exited)
                    break MpvEndReason::Quit;
                };

                match inbound {
                    MpvInboundMessage::PropertyChange { name, data, .. } => {
                        // Handle multi-episode `playlist-pos` switchover outside inner locks
                        if name == "playlist-pos" {
                            if let Some(pos_i64) = data.as_i64().filter(|&p| p >= 0) {
                                let next_idx = pos_i64 as usize;
                                if next_idx != active_idx {
                                    let (maybe_next, total_count) = {
                                        let slots = playlist_slots.read().await;
                                        (slots.get(next_idx).cloned(), slots.len() as u32)
                                    };

                                    if let Some(next_slot) = maybe_next {
                                        // 1. Report `Stopped` for the outgoing episode
                                        if !reported_stopped_for_slot {
                                            let prev_ticks = if outgoing_slot_eof && known_duration_ticks > 0 {
                                                known_duration_ticks
                                            } else {
                                                last_valid_ticks
                                            };
                                            let stopped_prev = PlaybackStoppedPayload {
                                                item_id: active_slot.item_id.clone(),
                                                media_source_id: active_slot.media_source_id.clone(),
                                                play_session_id: active_slot.play_session_id.clone(),
                                                position_ticks: prev_ticks,
                                            };
                                            let emby = ctx.emby_state.clone();
                                            tokio::spawn(async move {
                                                let _ = emby.report_stopped(stopped_prev, ignore_ssl).await;
                                            });
                                        }

                                        // 2. Activate new episode slot metadata
                                        active_idx = next_idx;
                                        active_slot = next_slot.clone();
                                        last_valid_ticks = active_slot.start_ticks.max(0);
                                        known_duration_ticks = active_slot.duration_ticks.unwrap_or(0).max(0);
                                        reported_playing = false;
                                        reported_stopped_for_slot = false;
                                        outgoing_slot_eof = false;

                                        let media_title = match &active_slot.sub_title {
                                            Some(sub) if !sub.trim().is_empty() => {
                                                format!("{} · {}", active_slot.title, sub.trim())
                                            }
                                            _ => active_slot.title.clone(),
                                        };
                                        let _ = ctx.ipc.send_nowait(vec![
                                            json!("set_property"),
                                            json!("force-media-title"),
                                            json!(media_title),
                                        ]);
                                            let _ = ctx.ipc.send_nowait(vec![
                                                json!("set_property"),
                                                json!("title"),
                                                json!(""),
                                            ]);
                                            if ctx.session_info.player_mode == PlayerMode::EmbeddedOsd {
                                                let cur_mpv_hwnd =
                                                    ctx.mpv_state.active_mpv_hwnd.load(Ordering::SeqCst);
                                                if cur_mpv_hwnd != 0 && ctx.osd_hwnd != 0 {
                                                    win32::clear_osd_redirection_surface(ctx.osd_hwnd);
                                                    win32::strip_mpv_window_chrome(cur_mpv_hwnd);
                                                    win32::sync_mpv_bounds_to_osd(ctx.osd_hwnd, cur_mpv_hwnd);
                                                }
                                            }

                                        for ext_sub in &active_slot.external_subtitles {
                                            if !ext_sub.url.trim().is_empty() {
                                                let _ = ctx.ipc.send_nowait(vec![
                                                    json!("sub-add"),
                                                    json!(ext_sub.url.trim()),
                                                    json!("auto"),
                                                    json!(ext_sub.title),
                                                ]);
                                            }
                                        }

                                        {
                                            let mut st_guard = ctx.mpv_state.current_state.write().await;
                                            let mut stats_guard = ctx.mpv_state.current_stats.write().await;
                                            if let Some(st) = st_guard.as_mut() {
                                                if st.session_id == ctx.session_info.session_id {
                                                    st.item_id = active_slot.item_id.clone();
                                                    st.title = active_slot.title.clone();
                                                    st.sub_title = active_slot.sub_title.clone();
                                                    st.year = active_slot.year;
                                                    st.logo_url = active_slot.logo_url.clone();
                                                    st.position_seconds = ticks_to_seconds(last_valid_ticks);
                                                    st.duration_seconds = ticks_to_seconds(known_duration_ticks);
                                                    st.buffering = true;
                                                    st.playlist_pos = Some(next_idx as u32);
                                                    st.playlist_count = Some(total_count);
                                                    let _ = ctx.app.emit(MPV_EVENT_STATE_CHANGED, &*st);
                                                }
                                            }
                                            if let Some(stats) = stats_guard.as_mut() {
                                                stats.file_name = extract_filename_from_url(&active_slot.stream_url);
                                                stats.media_source_id = active_slot.media_source_id.clone();
                                                stats.play_session_id = active_slot.play_session_id.clone();
                                                stats.file_size = active_slot.file_size;
                                                stats.container_format = active_slot.container.clone();
                                            }
                                        }

                                        let ep_changed = MpvEpisodeChangedPayload {
                                            session_id: ctx.session_info.session_id.clone(),
                                            playlist_pos: next_idx as u32,
                                            playlist_count: total_count,
                                            item_id: active_slot.item_id.clone(),
                                            media_source_id: active_slot.media_source_id.clone(),
                                            play_session_id: active_slot.play_session_id.clone(),
                                            title: active_slot.title.clone(),
                                            sub_title: active_slot.sub_title.clone(),
                                            year: active_slot.year,
                                            logo_url: active_slot.logo_url.clone(),
                                            duration_ticks: active_slot.duration_ticks,
                                        };
                                        let _ = ctx.app.emit(MPV_EVENT_EPISODE_CHANGED, &ep_changed);
                                    }
                                    continue;
                                }
                            }
                        }

                        let mut emit_state_immediately = false;
                        let mut emit_state_throttled = false;
                        let mut emit_tracks = false;
                        let mut emit_stats = false;
                        let mut emit_stats_immediately = false;

                        {
                            let mut st_guard = ctx.mpv_state.current_state.write().await;
                            let mut stats_guard = ctx.mpv_state.current_stats.write().await;

                            if let Some(st) = st_guard.as_mut() {
                                if st.session_id == ctx.session_info.session_id {
                                    match name.as_str() {
                                        "time-pos" => {
                                            if let Some(secs) = data.as_f64() {
                                                if secs.is_finite() && secs >= 0.0 {
                                                    st.position_seconds = secs;
                                                    let ticks = seconds_to_ticks(secs);
                                                    if ticks > 0 {
                                                        last_valid_ticks = ticks;
                                                    }
                                                    emit_state_throttled = true;
                                                }
                                            }
                                        }
                                        "duration" => {
                                            if let Some(dur) = data.as_f64() {
                                                if dur.is_finite() && dur > 0.0 {
                                                    st.duration_seconds = dur;
                                                    known_duration_ticks = seconds_to_ticks(dur);
                                                    emit_state_immediately = true;
                                                }
                                            }
                                        }
                                        "pause" => {
                                            if let Some(p) = data.as_bool() {
                                                let changed = st.paused != p;
                                                st.paused = p;
                                                emit_state_immediately = true;
                                                if changed && reported_playing {
                                                    let ev = if p { "Pause" } else { "Unpause" };
                                                    let payload = build_slot_progress_payload(
                                                        &active_slot,
                                                        st,
                                                        last_valid_ticks,
                                                        Some(ev),
                                                    );
                                                    let emby = ctx.emby_state.clone();
                                                    tokio::spawn(async move {
                                                        let _ = emby.report_progress(payload, ignore_ssl).await;
                                                    });
                                                }
                                            }
                                        }
                                        "paused-for-cache" => {
                                            if let Some(b) = data.as_bool() {
                                                st.buffering = b;
                                                emit_state_immediately = true;
                                            }
                                        }
                                        "eof-reached" => {
                                            if data.as_bool() == Some(true) {
                                                let total_slots = playlist_slots.read().await.len();
                                                if active_idx + 1 >= total_slots {
                                                    break MpvEndReason::Eof;
                                                }
                                            }
                                        }
                                        "playlist-pos" => {
                                            if let Some(p) = data.as_i64().filter(|&p| p >= 0) {
                                                st.playlist_pos = Some(p as u32);
                                                emit_state_immediately = true;
                                            }
                                        }
                                        "playlist-count" => {
                                            if let Some(c) = data.as_u64().filter(|&c| c > 0) {
                                                st.playlist_count = Some(c as u32);
                                                emit_state_immediately = true;
                                            }
                                        }
                                        "volume" => {
                                            if let Some(v) = data.as_f64() {
                                                st.volume = v;
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.ao_volume = v;
                                                }
                                                emit_state_immediately = true;
                                            }
                                        }
                                        "mute" => {
                                            if let Some(m) = data.as_bool() {
                                                st.muted = m;
                                                emit_state_immediately = true;
                                            }
                                        }
                                        "speed" => {
                                            if let Some(sp) = data.as_f64() {
                                                st.speed = sp;
                                                emit_state_immediately = true;
                                            }
                                        }
                                        "aid" => {
                                            st.aid = parse_mpv_track_id(&data);
                                            emit_state_immediately = true;
                                        }
                                        "sid" => {
                                            st.sid = parse_mpv_track_id(&data);
                                            emit_state_immediately = true;
                                        }
                                        "secondary-sid" => {
                                            st.secondary_sid = parse_mpv_track_id(&data);
                                            emit_state_immediately = true;
                                        }
                                        "fullscreen" => {
                                            let _ = data;
                                        }
                                        "track-list" => {
                                            st.tracks = parse_mpv_track_list(&data);
                                            emit_tracks = true;
                                            emit_state_immediately = true;
                                        }
                                        "chapter-list" => {
                                            st.chapters = parse_mpv_chapter_list(&data);
                                            emit_state_immediately = true;
                                        }
                                        "video-bitrate" => {
                                            if let Some(br) = data.as_f64() {
                                                let bps = br.max(0.0) as u64;
                                                st.video_bitrate = bps;
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.video_bitrate = bps;
                                                }
                                                emit_state_throttled = true;
                                                emit_stats = true;
                                            }
                                        }
                                        "audio-bitrate" => {
                                            if let Some(br) = data.as_f64() {
                                                let bps = br.max(0.0) as u64;
                                                st.audio_bitrate = bps;
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.audio_bitrate = bps;
                                                }
                                                emit_stats = true;
                                            }
                                        }
                                        "demuxer-cache-duration" => {
                                            if let Some(cd) = data.as_f64() {
                                                let secs = cd.max(0.0);
                                                st.buffered_seconds = st.position_seconds + secs;
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.cache_duration_seconds = secs;
                                                }
                                                emit_state_throttled = true;
                                            }
                                        }
                                        "demuxer-cache-state" => {
                                            if let Some(stats) = stats_guard.as_mut() {
                                                if let Some(bytes) = data
                                                    .get("fw-bytes")
                                                    .and_then(Value::as_u64)
                                                    .or_else(|| data.get("total-bytes").and_then(Value::as_u64))
                                                {
                                                    stats.total_cache_bytes = bytes;
                                                    emit_stats = true;
                                                }
                                            }
                                        }
                                        "video-params" => {
                                            if let Some(stats) = stats_guard.as_mut() {
                                                apply_video_params_to_stats(stats, &data);
                                                emit_stats = true;
                                            }
                                            if !data.is_null() {
                                                let cur_mpv_hwnd = ctx
                                                    .mpv_state
                                                    .active_mpv_hwnd
                                                    .load(Ordering::SeqCst);
                                                if cur_mpv_hwnd != 0 && ctx.osd_hwnd != 0 {
                                                    win32::strip_mpv_window_chrome(cur_mpv_hwnd);
                                                    win32::sync_mpv_bounds_to_osd(
                                                        ctx.osd_hwnd,
                                                        cur_mpv_hwnd,
                                                    );
                                                }
                                            }
                                        }
                                        "dropped-frame-count" => {
                                            if let Some(d) = data.as_u64() {
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.dropped_frames = d;
                                                    emit_stats = true;
                                                }
                                            }
                                        }
                                        "decoder-frame-drop-count" => {
                                            if let Some(d) = data.as_u64() {
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.decoder_dropped_frames = d;
                                                    emit_stats = true;
                                                }
                                            }
                                        }
                                        "hwdec-current" => {
                                            if let Some(hw) = data.as_str() {
                                                if let Some(stats) = stats_guard.as_mut() {
                                                    stats.hwdec_current = hw.to_string();
                                                    emit_stats = true;
                                                }
                                            }
                                        }
                                        "glsl-shaders" => {
                                            let parsed = parse_glsl_shaders_value(&data);
                                            if let Some(inferred) =
                                                portable::infer_preset_from_shaders(&parsed)
                                            {
                                                if inferred != Anime4kPreset::Off {
                                                    if st.shader_preset != inferred {
                                                        st.shader_preset = inferred;
                                                        emit_state_immediately = true;
                                                    }
                                                }
                                            }
                                            if let Some(stats) = stats_guard.as_mut() {
                                                stats.active_shaders = parsed;
                                                emit_stats_immediately = true;
                                            }
                                        }
                                        _ => {}
                                    }

                                    let now = Instant::now();
                                    if emit_tracks {
                                        let _ = ctx.app.emit(MPV_EVENT_TRACKS_CHANGED, &st.tracks);
                                    }
                                    if emit_state_immediately
                                        || (emit_state_throttled
                                            && now.duration_since(last_ui_emit) >= Duration::from_millis(180))
                                    {
                                        last_ui_emit = now;
                                        let _ = ctx.app.emit(MPV_EVENT_STATE_CHANGED, &*st);
                                    }
                                    if emit_stats_immediately
                                        || (emit_stats
                                            && now.duration_since(last_stats_emit) >= Duration::from_millis(900))
                                    {
                                        if let Some(stats) = stats_guard.as_ref() {
                                            last_stats_emit = now;
                                            let _ = ctx.app.emit(MPV_EVENT_STATS_UPDATED, &*stats);
                                        }
                                    }
                                }
                            }
                        }
                    }

                    MpvInboundMessage::Event { name, raw } => {
                        match name.as_str() {
                            "file-loaded" => {
                                {
                                    let mut st_guard = ctx.mpv_state.current_state.write().await;
                                    if let Some(st) = st_guard.as_mut() {
                                        if st.session_id == ctx.session_info.session_id {
                                            st.buffering = false;
                                            let _ = ctx.app.emit(MPV_EVENT_STATE_CHANGED, &*st);
                                        }
                                    }
                                }

                                // Re-assert Win32 chrome strip, bounds & OSD focus after mpv video output initializes
                                if ctx.osd_hwnd != 0 {
                                    win32::clear_osd_redirection_surface(ctx.osd_hwnd);
                                    let mpv_hwnd = ctx.mpv_state.active_mpv_hwnd.load(Ordering::SeqCst);
                                    if mpv_hwnd != 0 {
                                        win32::strip_mpv_window_chrome(mpv_hwnd);
                                        win32::sync_mpv_bounds_to_osd(ctx.osd_hwnd, mpv_hwnd);
                                    }
                                    let in_startup_window =
                                        session_started_at.elapsed() < Duration::from_secs(5);
                                    win32::focus_osd_window_if_app_active(
                                        &ctx.app,
                                        ctx.osd_hwnd,
                                        mpv_hwnd,
                                        in_startup_window,
                                    );
                                }

                                // Populate initial codec/VO metadata into stats
                                refresh_stats_via_ipc(&ctx.ipc, &ctx.mpv_state.current_stats).await;

                                // Report `POST /Sessions/Playing` to Emby for active slot
                                if !reported_playing {
                                    reported_playing = true;
                                    if let Some(st) = ctx.mpv_state.snapshot().await {
                                        let payload = build_slot_progress_payload(
                                            &active_slot,
                                            &st,
                                            last_valid_ticks,
                                            None,
                                        );
                                        let _ = ctx.emby_state.report_playing(payload, ignore_ssl).await;
                                    }
                                }

                                // Kick off non-blocking background episode playlist pre-mounting once
                                if !premount_started {
                                    premount_started = true;
                                    let entries = std::mem::take(&mut ctx.pending_queue_entries);
                                    spawn_playlist_premounter(
                                        ctx.app.clone(),
                                        ctx.mpv_state.clone(),
                                        ctx.emby_state.clone(),
                                        ctx.ipc.clone(),
                                        playlist_slots.clone(),
                                        ctx.session_info.session_id.clone(),
                                        active_slot.item_id.clone(),
                                        entries,
                                        ctx.series_id.clone(),
                                        ctx.season_id.clone(),
                                        ctx.settings_snapshot.clone(),
                                    );
                                }
                            }
                            "playback-restart" | "seek" => {
                                if ctx.osd_hwnd != 0 {
                                    win32::clear_osd_redirection_surface(ctx.osd_hwnd);
                                    let mpv_hwnd = ctx.mpv_state.active_mpv_hwnd.load(Ordering::SeqCst);
                                    if mpv_hwnd != 0 {
                                        win32::strip_mpv_window_chrome(mpv_hwnd);
                                        win32::sync_mpv_bounds_to_osd(ctx.osd_hwnd, mpv_hwnd);
                                    }
                                }
                                if reported_playing {
                                    if let Some(st) = ctx.mpv_state.snapshot().await {
                                        let payload = build_slot_progress_payload(
                                            &active_slot,
                                            &st,
                                            last_valid_ticks,
                                            Some("TimeUpdate"),
                                        );
                                        let emby = ctx.emby_state.clone();
                                        tokio::spawn(async move {
                                            let _ = emby.report_progress(payload, ignore_ssl).await;
                                        });
                                    }
                                }
                            }
                            "video-reconfig" => {
                                if ctx.osd_hwnd != 0 {
                                    win32::clear_osd_redirection_surface(ctx.osd_hwnd);
                                    let mpv_hwnd = ctx.mpv_state.active_mpv_hwnd.load(Ordering::SeqCst);
                                    if mpv_hwnd != 0 {
                                        win32::strip_mpv_window_chrome(mpv_hwnd);
                                        win32::sync_mpv_bounds_to_osd(ctx.osd_hwnd, mpv_hwnd);
                                    }
                                }
                            }
                            "end-file" => {
                                let reason_str = raw
                                    .get("reason")
                                    .and_then(Value::as_str)
                                    .unwrap_or("quit");
                                match reason_str {
                                    "eof" => {
                                        let total_slots = playlist_slots.read().await.len();
                                        if active_idx + 1 < total_slots {
                                            // Advancing to next pre-mounted episode in mpv playlist
                                            let eof_ticks = if known_duration_ticks > 0 {
                                                known_duration_ticks
                                            } else {
                                                last_valid_ticks
                                            };
                                            let stopped_cur = PlaybackStoppedPayload {
                                                item_id: active_slot.item_id.clone(),
                                                media_source_id: active_slot.media_source_id.clone(),
                                                play_session_id: active_slot.play_session_id.clone(),
                                                position_ticks: eof_ticks,
                                            };
                                            reported_stopped_for_slot = true;
                                            outgoing_slot_eof = true;
                                            let emby = ctx.emby_state.clone();
                                            tokio::spawn(async move {
                                                let _ = emby.report_stopped(stopped_cur, ignore_ssl).await;
                                            });
                                        } else {
                                            break MpvEndReason::Eof;
                                        }
                                    }
                                    "error" => {
                                        let err_detail = raw
                                            .get("file_error")
                                            .and_then(Value::as_str)
                                            .unwrap_or("媒体流加载或解码失败");
                                        emit_mpv_error(
                                            &ctx.app,
                                            Some(&ctx.session_info.session_id),
                                            "MPV_STREAM_ERROR",
                                            &format!("播放出错: {err_detail}"),
                                            Some(raw.to_string()),
                                        );
                                        break MpvEndReason::Error;
                                    }
                                    "stop" | "redirect" => {
                                        let total_slots = playlist_slots.read().await.len();
                                        if total_slots > 1 {
                                            let next_pos = ctx
                                                .ipc
                                                .get_property("playlist-pos")
                                                .await
                                                .ok()
                                                .and_then(|v| v.as_i64())
                                                .unwrap_or(-1);
                                            if next_pos >= 0 {
                                                continue;
                                            }
                                        }
                                        break MpvEndReason::Stop;
                                    }
                                    _ => break MpvEndReason::Quit,
                                }
                            }
                            _ => {}
                        }
                    }

                    MpvInboundMessage::CommandReply { .. } => {}
                }
            }

            Some(mut ev_name) = ctx.progress_rx.recv() => {
                // Debounce rapid sequential state updates (e.g. scrubber drag / volume wheel)
                tokio::time::sleep(Duration::from_millis(200)).await;
                while let Ok(newer) = ctx.progress_rx.try_recv() {
                    ev_name = newer;
                }
                if reported_playing {
                    if let Some(st) = ctx.mpv_state.snapshot().await {
                        let payload = build_slot_progress_payload(
                            &active_slot,
                            &st,
                            last_valid_ticks,
                            Some(&ev_name),
                        );
                        let _ = ctx.emby_state.report_progress(payload, ignore_ssl).await;
                    }
                }
            }

            _ = progress_interval.tick() => {
                if reported_playing {
                    if let Some(st) = ctx.mpv_state.snapshot().await {
                        let payload = build_slot_progress_payload(
                            &active_slot,
                            &st,
                            last_valid_ticks,
                            Some("TimeUpdate"),
                        );
                        let _ = ctx.emby_state.report_progress(payload, ignore_ssl).await;
                    }
                }
            }

            _ = ctx.child.wait() => {
                break MpvEndReason::Quit;
            }
        }
    };

    // Ensure `mpv.exe` terminates cleanly (needed especially when `eof-reached` fires with `--keep-open=yes`)
    let _ = ctx.ipc.send_nowait(vec![json!("quit")]);
    if tokio::time::timeout(Duration::from_millis(450), ctx.child.wait())
        .await
        .is_err()
    {
        let _ = ctx.child.kill().await;
    }

    let final_position_ticks = if end_reason == MpvEndReason::Eof && known_duration_ticks > 0 {
        known_duration_ticks
    } else {
        last_valid_ticks
    };

    let completed_watched = has_completed_watched_threshold(
        final_position_ticks,
        known_duration_ticks,
        watched_threshold_percent,
    );

    if !reported_stopped_for_slot {
        let stopped_payload = PlaybackStoppedPayload {
            item_id: active_slot.item_id.clone(),
            media_source_id: active_slot.media_source_id.clone(),
            play_session_id: active_slot.play_session_id.clone(),
            position_ticks: final_position_ticks,
        };
        let _ = ctx
            .emby_state
            .report_stopped(stopped_payload, ignore_ssl)
            .await;
    }

    // Tear down windows unless immediately preempted by another `mpv_play` call
    if !preempted {
        ctx.mpv_state.active_mpv_hwnd.store(0, Ordering::SeqCst);
        if ctx.session_info.player_mode == PlayerMode::EmbeddedOsd {
            ctx.mpv_state.closing_guard.store(true, Ordering::SeqCst);
            win32::detach_osd_owner(ctx.osd_hwnd);
            // Restore & focus main window BEFORE closing player-osd so our process retains foreground rights
            win32::restore_and_focus_main_window(&ctx.app);
            if let Some(osd_win) = ctx.app.get_webview_window(win32::PLAYER_OSD_WINDOW_LABEL) {
                let _ = osd_win.close();
            }
        } else {
            win32::restore_and_focus_main_window(&ctx.app);
        }
    }

    // Clear active session state only if we are still the current session
    {
        let mut ctrl_guard = ctx.mpv_state.active_control.lock().await;
        if ctrl_guard
            .as_ref()
            .map(|c| c.session_info.session_id == ctx.session_info.session_id)
            .unwrap_or(false)
        {
            *ctrl_guard = None;
        }
    }
    if !preempted {
        let mut st_guard = ctx.mpv_state.current_state.write().await;
        if st_guard
            .as_ref()
            .map(|s| s.session_id == ctx.session_info.session_id)
            .unwrap_or(false)
        {
            *st_guard = None;
        }
        let mut stats_guard = ctx.mpv_state.current_stats.write().await;
        *stats_guard = None;
    }

    let resolved_next_ep_id = if active_idx == 0 {
        ctx.next_episode_item_id
    } else {
        playlist_slots
            .read()
            .await
            .get(active_idx + 1)
            .map(|s| s.item_id.clone())
    };

    let ended_payload = MpvEndedPayload {
        session_id: ctx.session_info.session_id.clone(),
        item_id: active_slot.item_id.clone(),
        media_source_id: active_slot.media_source_id.clone(),
        play_session_id: active_slot.play_session_id.clone(),
        reason: end_reason,
        position_ticks: final_position_ticks,
        duration_ticks: known_duration_ticks,
        completed_watched_threshold: completed_watched,
        next_episode_item_id: resolved_next_ep_id,
    };
    let _ = ctx.app.emit(MPV_EVENT_EPISODE_ENDED, &ended_payload);
    let _ = ctx.done_tx.send(());
}

#[allow(clippy::too_many_arguments)]
fn spawn_playlist_premounter(
    app: AppHandle,
    mpv_state: Arc<MpvState>,
    emby_state: Arc<EmbyState>,
    ipc: MpvIpcClient,
    playlist_slots: Arc<RwLock<Vec<PlaylistSlotMeta>>>,
    session_id: String,
    initial_item_id: String,
    mut entries: Vec<MpvPlaylistEntry>,
    series_id: Option<String>,
    season_id: Option<String>,
    settings: AppSettings,
) {
    tokio::spawn(async move {
        let max_load = settings.player.series_load_count.clamp(1, 30) as usize;
        if max_load <= 1 {
            return;
        }

        // Auto-discover subsequent season episodes if caller launched from Home ContinueCard without `playlistQueue`
        if entries.is_empty() {
            if let Some(ref sid) = series_id {
                if let Ok(season_eps) = emby_state
                    .get_episodes(&settings.network, sid, season_id)
                    .await
                {
                    if let Some(cur_pos) = season_eps.iter().position(|e| e.id == initial_item_id) {
                        entries = season_eps
                            .into_iter()
                            .skip(cur_pos + 1)
                            .take(max_load.saturating_sub(1))
                            .map(|ep| {
                                let sub_label = match (ep.parent_index_number, ep.index_number) {
                                    (Some(s), Some(e)) => format!("S{s}E{e} - {}", ep.name),
                                    (_, Some(e)) => format!("第 {e} 集 - {}", ep.name),
                                    _ => ep.name.clone(),
                                };
                                MpvPlaylistEntry {
                                    item_id: ep.id,
                                    media_source_id: ep.media_sources.first().map(|m| m.id.clone()),
                                    title: ep.series_name.unwrap_or(ep.name),
                                    sub_title: Some(sub_label),
                                    year: ep.production_year,
                                    logo_url: None,
                                    start_position_ticks: Some(0),
                                    duration_ticks: ep.run_time_ticks,
                                    audio_stream_index: None,
                                    subtitle_stream_index: None,
                                }
                            })
                            .collect();
                    }
                }
            }
        }

        if entries.is_empty() {
            return;
        }

        for entry in entries {
            let pb_req = PlaybackInfoRequest {
                item_id: entry.item_id.clone(),
                media_source_id: entry
                    .media_source_id
                    .clone()
                    .filter(|s| !s.trim().is_empty()),
                audio_stream_index: entry.audio_stream_index.filter(|&i| i >= 0),
                subtitle_stream_index: entry.subtitle_stream_index.filter(|&i| i >= 0),
                start_time_ticks: entry.start_position_ticks,
                max_streaming_bitrate: None,
                force_direct_play: None,
            };

            let Ok(resolved) = emby_state
                .resolve_playback_source(pb_req, settings.network.ignore_ssl)
                .await
            else {
                continue;
            };

            let slot = PlaylistSlotMeta {
                item_id: entry.item_id,
                media_source_id: resolved.media_source.id,
                play_session_id: resolved.play_session_id,
                title: entry.title,
                sub_title: entry.sub_title,
                year: entry.year,
                logo_url: entry.logo_url,
                stream_url: resolved.stream_url.clone(),
                delivery_method: resolved.delivery_method,
                media_streams: resolved.media_source.media_streams,
                external_subtitles: resolved.external_subtitles,
                start_ticks: entry.start_position_ticks.unwrap_or(0).max(0),
                duration_ticks: resolved
                    .media_source
                    .run_time_ticks
                    .or(entry.duration_ticks),
                file_size: resolved.media_source.size,
                container: resolved.media_source.container,
            };

            let new_total = {
                let mut slots = playlist_slots.write().await;
                slots.push(slot);
                slots.len() as u32
            };

            if ipc
                .command(vec![
                    json!("loadfile"),
                    json!(resolved.stream_url),
                    json!("append"),
                ])
                .await
                .is_err()
            {
                // Session closed while pre-mounting
                break;
            }

            let mut st_guard = mpv_state.current_state.write().await;
            if let Some(st) = st_guard.as_mut() {
                if st.session_id == session_id {
                    st.playlist_count = Some(new_total);
                    let _ = app.emit(MPV_EVENT_STATE_CHANGED, &*st);
                } else {
                    break;
                }
            } else {
                break;
            }
        }
    });
}

fn build_slot_progress_payload(
    slot: &PlaylistSlotMeta,
    state: &MpvPlayerState,
    position_ticks: i64,
    event_name: Option<&str>,
) -> PlaybackProgressPayload {
    let audio_idx =
        map_mpv_track_to_emby_stream_index(&state.tracks, "audio", state.aid, &slot.media_streams);
    let sub_idx =
        map_mpv_track_to_emby_stream_index(&state.tracks, "sub", state.sid, &slot.media_streams);

    PlaybackProgressPayload {
        item_id: slot.item_id.clone(),
        media_source_id: slot.media_source_id.clone(),
        play_session_id: slot.play_session_id.clone(),
        position_ticks: position_ticks.max(0),
        is_paused: state.paused,
        is_muted: state.muted,
        volume_level: Some(state.volume.round().clamp(0.0, 100.0) as u32),
        audio_stream_index: audio_idx,
        subtitle_stream_index: sub_idx,
        play_method: Some(slot.delivery_method.clone()),
        event_name: event_name.map(ToString::to_string),
    }
}

async fn refresh_stats_via_ipc(ipc: &MpvIpcClient, stats_lock: &RwLock<Option<MpvStatsSnapshot>>) {
    let file_size = ipc
        .get_property("file-size")
        .await
        .ok()
        .and_then(|v| v.as_u64());
    let file_format = ipc
        .get_property("file-format")
        .await
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string));
    let current_vo = ipc
        .get_property("current-vo")
        .await
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string));
    let gpu_api = ipc
        .get_property("gpu-api")
        .await
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string));
    let avsync = ipc
        .get_property("avsync")
        .await
        .ok()
        .and_then(|v| v.as_f64());
    let display_fps = ipc
        .get_property("display-fps")
        .await
        .ok()
        .and_then(|v| v.as_f64());
    let video_codec = ipc
        .get_property("video-codec")
        .await
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string));
    let container_fps = ipc
        .get_property("container-fps")
        .await
        .ok()
        .and_then(|v| v.as_f64());
    let audio_codec = ipc
        .get_property("audio-codec-name")
        .await
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string));
    let current_ao = ipc
        .get_property("current-ao")
        .await
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string));
    let audio_params = ipc.get_property("audio-params").await.ok();
    let glsl_shaders = ipc
        .get_property("glsl-shaders")
        .await
        .ok()
        .map(|v| parse_glsl_shaders_value(&v));

    let mut guard = stats_lock.write().await;
    if let Some(stats) = guard.as_mut() {
        if file_size.is_some() {
            stats.file_size = file_size;
        }
        if file_format.is_some() {
            stats.container_format = file_format;
        }
        if let Some(vo) = current_vo {
            stats.video_output_driver = vo;
        }
        if let Some(api) = gpu_api {
            stats.gpu_api_context = api;
        }
        if let Some(av) = avsync {
            stats.av_sync_diff = av;
        }
        if let Some(dfps) = display_fps {
            stats.display_fps = dfps;
        }
        if let Some(vc) = video_codec {
            stats.video_codec = vc;
        }
        if let Some(vfps) = container_fps {
            stats.video_fps = vfps;
        }
        if let Some(ac) = audio_codec {
            stats.audio_codec = ac;
        }
        if let Some(ao) = current_ao {
            stats.audio_output_driver = ao;
        }
        if let Some(ap) = audio_params {
            if let Some(ch) = ap.get("channels").and_then(Value::as_str) {
                stats.audio_channels = ch.to_string();
            } else if let Some(ch_num) = ap.get("channel-count").and_then(Value::as_u64) {
                stats.audio_channels = format!("{ch_num} ch");
            }
            if let Some(fmt) = ap.get("format").and_then(Value::as_str) {
                stats.audio_format = fmt.to_string();
            }
            if let Some(sr) = ap.get("samplerate").and_then(Value::as_u64) {
                stats.audio_sample_rate = sr as u32;
            }
        }
        if let Some(shaders) = glsl_shaders {
            stats.active_shaders = shaders;
        }
    }
}

fn apply_video_params_to_stats(stats: &mut MpvStatsSnapshot, data: &Value) {
    if let Some(w) = data.get("w").and_then(Value::as_u64) {
        stats.video_width = w as u32;
    }
    if let Some(h) = data.get("h").and_then(Value::as_u64) {
        stats.video_height = h as u32;
    }
    if let Some(dw) = data.get("dw").and_then(Value::as_u64) {
        stats.output_width = dw as u32;
    }
    if let Some(dh) = data.get("dh").and_then(Value::as_u64) {
        stats.output_height = dh as u32;
    }
    if let Some(pf) = data.get("pixelformat").and_then(Value::as_str) {
        stats.pixel_format = pf.to_string();
    }
    if let Some(cl) = data.get("colorlevels").and_then(Value::as_str) {
        stats.color_levels = cl.to_string();
    }
    if let Some(cm) = data.get("colormatrix").and_then(Value::as_str) {
        stats.colormatrix = cm.to_string();
    }
    if let Some(pr) = data.get("primaries").and_then(Value::as_str) {
        stats.primaries = pr.to_string();
    }
    if let Some(gm) = data.get("gamma").and_then(Value::as_str) {
        stats.gamma_transfer = gm.to_string();
    }
}

fn track_selection_to_json(sel: &TrackSelection) -> Value {
    match sel {
        TrackSelection::Off => json!("no"),
        TrackSelection::Auto => json!("auto"),
        TrackSelection::Id { id } => json!(*id),
    }
}

fn track_selection_to_opt_id(sel: &TrackSelection) -> Option<i32> {
    match sel {
        TrackSelection::Off | TrackSelection::Auto => None,
        TrackSelection::Id { id } => Some(*id),
    }
}

pub fn parse_mpv_track_id(val: &Value) -> Option<i32> {
    if let Some(n) = val.as_i64() {
        if n > 0 {
            return Some(n as i32);
        }
    }
    if let Some(s) = val.as_str() {
        if let Ok(n) = s.parse::<i32>() {
            if n > 0 {
                return Some(n);
            }
        }
    }
    None
}

pub fn parse_mpv_track_list(val: &Value) -> Vec<MpvTrackItem> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| {
            let id = item.get("id")?.as_i64()? as i32;
            let track_type = item.get("type")?.as_str()?.to_string();
            Some(MpvTrackItem {
                id,
                track_type,
                title: item
                    .get("title")
                    .and_then(Value::as_str)
                    .map(ToString::to_string),
                lang: item
                    .get("lang")
                    .and_then(Value::as_str)
                    .map(ToString::to_string),
                codec: item
                    .get("codec")
                    .and_then(Value::as_str)
                    .map(ToString::to_string),
                selected: item
                    .get("selected")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                is_default: item
                    .get("default")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                is_external: item
                    .get("external")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                ff_index: item
                    .get("ff-index")
                    .and_then(Value::as_i64)
                    .map(|v| v as i32),
            })
        })
        .collect()
}

pub fn parse_mpv_chapter_list(val: &Value) -> Vec<MpvChapterItem> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };
    arr.iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            let time_seconds = item.get("time")?.as_f64()?;
            let title = item
                .get("title")
                .and_then(Value::as_str)
                .map(ToString::to_string)
                .unwrap_or_else(|| format!("章节 {}", idx + 1));
            Some(MpvChapterItem {
                title,
                time_seconds,
            })
        })
        .collect()
}

fn extract_filename_from_url(url: &str) -> String {
    let without_scheme = url.split("://").nth(1).unwrap_or(url);
    if let Some(pos) = without_scheme.rfind('/') {
        let tail = &without_scheme[pos + 1..];
        if !tail.is_empty() {
            return tail.to_string();
        }
    }
    url.to_string()
}

async fn read_child_stderr_snippet(child: &mut tokio::process::Child) -> Option<String> {
    let mut stderr = child.stderr.take()?;
    let mut buf = vec![0_u8; 2048];
    match tokio::time::timeout(Duration::from_millis(200), stderr.read(&mut buf)).await {
        Ok(Ok(n)) if n > 0 => Some(String::from_utf8_lossy(&buf[..n]).trim().to_string()),
        _ => None,
    }
}

fn emit_mpv_error(
    app: &AppHandle,
    session_id: Option<&str>,
    code: &str,
    message: &str,
    raw_output: Option<String>,
) {
    let payload = MpvErrorPayload {
        session_id: session_id.map(ToString::to_string),
        code: code.to_string(),
        message: message.to_string(),
        raw_output,
    };
    let _ = app.emit(MPV_EVENT_ERROR, &payload);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::emby::models::EMBY_TICKS_PER_SECOND;

    fn dummy_stream(index: i32, stream_type: &str, is_external: bool) -> EmbyMediaStream {
        EmbyMediaStream {
            index,
            stream_type: stream_type.to_string(),
            codec: Some("flac".to_string()),
            profile: None,
            language: Some("chi".to_string()),
            display_language: None,
            display_title: None,
            title: None,
            is_default: index == 1,
            is_forced: false,
            is_external,
            delivery_url: None,
            bit_rate: None,
            video_range: None,
            bit_depth: None,
            pixel_format: None,
            width: None,
            height: None,
            aspect_ratio: None,
            average_frame_rate: None,
            real_frame_rate: None,
            color_space: None,
            color_transfer: None,
            color_primaries: None,
            channels: None,
            channel_layout: None,
            sample_rate: None,
            is_text_subtitle_stream: None,
            supports_external_stream: None,
        }
    }

    #[test]
    fn test_ticks_and_seconds_math() {
        assert_eq!(seconds_to_ticks(0.0), 0);
        assert_eq!(seconds_to_ticks(-5.0), 0);
        assert_eq!(seconds_to_ticks(f64::NAN), 0);
        assert_eq!(seconds_to_ticks(1.0), EMBY_TICKS_PER_SECOND);
        assert_eq!(seconds_to_ticks(16.5), 165_000_000);

        assert!((ticks_to_seconds(165_000_000) - 16.5).abs() < 1e-6);
        assert_eq!(ticks_to_seconds(0), 0.0);
        assert_eq!(ticks_to_seconds(-100), 0.0);

        assert!(has_completed_watched_threshold(800, 1000, 80));
        assert!(!has_completed_watched_threshold(799, 1000, 80));
        assert!(!has_completed_watched_threshold(500, 0, 80));
    }

    #[test]
    fn test_emby_to_mpv_stream_mapping() {
        let streams = vec![
            dummy_stream(0, "Video", false),
            dummy_stream(1, "Audio", false),
            dummy_stream(2, "Audio", false),
            dummy_stream(3, "Subtitle", false),
            dummy_stream(4, "Subtitle", false),
            dummy_stream(5, "Subtitle", true),
        ];

        assert_eq!(map_emby_stream_to_mpv_aid(&streams, 1), Some(1));
        assert_eq!(map_emby_stream_to_mpv_aid(&streams, 2), Some(2));
        assert_eq!(map_emby_stream_to_mpv_aid(&streams, 99), None);

        let ext_indices = vec![5, 6];
        assert_eq!(
            map_emby_stream_to_mpv_sid(&streams, &ext_indices, 3),
            Some(1)
        );
        assert_eq!(
            map_emby_stream_to_mpv_sid(&streams, &ext_indices, 4),
            Some(2)
        );
        assert_eq!(
            map_emby_stream_to_mpv_sid(&streams, &ext_indices, 5),
            Some(3)
        );
        assert_eq!(
            map_emby_stream_to_mpv_sid(&streams, &ext_indices, 6),
            Some(4)
        );
    }

    #[test]
    fn test_ipc_json_framing_and_parsing() {
        let encoded = ipc::encode_ipc_command(&[json!("set_property"), json!("pause"), json!(true)], 42);
        assert!(encoded.ends_with('\n'));
        let val: Value = serde_json::from_str(encoded.trim()).expect("valid json");
        assert_eq!(val["request_id"], 42);
        assert_eq!(val["command"][0], "set_property");
        assert_eq!(val["command"][1], "pause");
        assert_eq!(val["command"][2], true);

        // Command reply parsing
        let reply = ipc::parse_ipc_line(r#"{"data": 12345, "request_id": 7, "error": "success"}"#)
            .expect("valid")
            .expect("some");
        match reply {
            MpvInboundMessage::CommandReply {
                request_id,
                error,
                data,
            } => {
                assert_eq!(request_id, 7);
                assert_eq!(error, "success");
                assert_eq!(data, json!(12345));
            }
            _ => panic!("expected CommandReply"),
        }

        // Property change parsing
        let prop = ipc::parse_ipc_line(
            r#"{"event":"property-change","id":1,"name":"time-pos","data":93.42}"#,
        )
        .expect("valid")
        .expect("some");
        match prop {
            MpvInboundMessage::PropertyChange {
                observe_id,
                name,
                data,
            } => {
                assert_eq!(observe_id, 1);
                assert_eq!(name, "time-pos");
                assert!((data.as_f64().unwrap() - 93.42).abs() < 1e-6);
            }
            _ => panic!("expected PropertyChange"),
        }

        // Lifecycle event parsing
        let ev = ipc::parse_ipc_line(r#"{"event":"end-file","reason":"eof"}"#)
            .expect("valid")
            .expect("some");
        match ev {
            MpvInboundMessage::Event { name, raw } => {
                assert_eq!(name, "end-file");
                assert_eq!(raw["reason"], "eof");
            }
            _ => panic!("expected Event"),
        }
    }

    #[test]
    fn test_shader_presets_and_zoom_commands() {
        assert!(portable::anime4k_preset_basenames(Anime4kPreset::Off).is_empty());
        assert_eq!(
            portable::anime4k_preset_basenames(Anime4kPreset::HqA).len(),
            6
        );
        assert_eq!(
            portable::anime4k_preset_basenames(Anime4kPreset::FastAa).len(),
            7
        );

        let temp_dir = std::env::temp_dir().join(format!("emby_mpv_test_{}", Uuid::new_v4()));
        portable::ensure_portable_config_seeded(&temp_dir).expect("seed portable_config");
        assert!(temp_dir.join("mpv.conf").is_file());
        let seeded_mpv_conf =
            std::fs::read_to_string(temp_dir.join("mpv.conf")).expect("read mpv.conf");
        assert!(seeded_mpv_conf.contains("vo=gpu-next"));
        assert!(seeded_mpv_conf.contains("hwdec=auto-safe"));
        assert!(seeded_mpv_conf.contains("scale=spline36"));
        assert!(seeded_mpv_conf.contains("dscale=mitchell"));
        assert!(temp_dir.join("shaders").join("cas_light_sharpen.glsl").is_file());
        assert!(temp_dir.join("shaders").join("LICENSE-Anime4K.txt").is_file());

        // Verify all 14 embedded official bloc97/Anime4K v4.0.1 CNN files are seeded with valid mpv headers
        assert_eq!(portable::EMBEDDED_ANIME4K_SHADERS.len(), 14);
        for &(name, src) in portable::EMBEDDED_ANIME4K_SHADERS {
            let seeded_path = temp_dir.join("shaders").join(name);
            assert!(seeded_path.is_file(), "missing seeded shader {name}");
            assert!(
                (src.contains("MIT License") || src.contains("unlicense.org"))
                    && (src.contains("//!DESC Anime4K-v4.0-")
                        || src.contains("//!DESC Anime4K-v3.2-")),
                "{name} must be official bloc97/Anime4K v4.0.1 release shader"
            );
            assert!(
                !src.contains(portable::LEGACY_HEURISTIC_ANIME4K_MARKER),
                "{name} must not contain legacy heuristic marker"
            );
            assert!(src.contains("//!HOOK MAIN"), "{name} missing //!HOOK MAIN");
            assert!(src.contains("//!BIND "), "{name} missing //!BIND directive");
            assert!(src.contains("vec4 hook()"), "{name} missing vec4 hook()");
            assert!(!src.contains("||"), "{name} must use pure RPN in //!WHEN without ||");
        }

        // Verify automatic migration overwrites legacy `//!DESC Anime4K-v4.x-` shaders
        // while preserving custom user-modified shaders untouched.
        let legacy_target = temp_dir.join("shaders").join("Anime4K_Restore_CNN_VL.glsl");
        let custom_target = temp_dir.join("shaders").join("Anime4K_Clamp_Highlights.glsl");
        std::fs::write(
            &legacy_target,
            "//!DESC Anime4K-v4.x-Restore-Broken\n//!HOOK MAIN\nvec4 hook() { return vec4(0.0); }\n",
        )
        .expect("write legacy placeholder");
        let custom_shader = "//!DESC CustomUserShader\n//!HOOK MAIN\n//!BIND HOOKED\nvec4 hook() { return HOOKED_texOff(0); }\n";
        std::fs::write(&custom_target, custom_shader).expect("write custom shader");

        portable::ensure_portable_config_seeded(&temp_dir).expect("re-seed with migration");

        let upgraded_vl = std::fs::read_to_string(&legacy_target).expect("read upgraded VL");
        assert!(
            upgraded_vl.contains("Anime4K-v4.0-Restore-CNN-(VL)-Conv-4x3x3x3"),
            "legacy heuristic shader must be automatically overwritten with official CNN shader"
        );
        assert!(upgraded_vl.len() > 100_000, "VL CNN shader should be >100 KB");

        let preserved_custom = std::fs::read_to_string(&custom_target).expect("read custom");
        assert_eq!(
            preserved_custom, custom_shader,
            "user-customized shader without legacy marker must never be overwritten"
        );

        // Verify `change-list glsl-shaders clr` + sequential `append` with forward-slash abs paths
        let hqa_cmds = shader_preset_ipc_commands(Anime4kPreset::HqA, &temp_dir);
        assert_eq!(hqa_cmds.len(), 7); // 1 clr + 6 append
        assert_eq!(
            hqa_cmds[0],
            vec![json!("change-list"), json!("glsl-shaders"), json!("clr"), json!("")]
        );
        assert_eq!(hqa_cmds[1][0], "change-list");
        assert_eq!(hqa_cmds[1][1], "glsl-shaders");
        assert_eq!(hqa_cmds[1][2], "append");
        let first_path = hqa_cmds[1][3].as_str().expect("string path");
        assert!(!first_path.contains('\\'), "must use forward slashes: {first_path}");
        assert!(!first_path.starts_with("//?/"), "must strip \\\\?\\ prefix: {first_path}");
        assert!(first_path.ends_with("/Anime4K_Clamp_Highlights.glsl"));
        assert!(Path::new(first_path).is_file());

        // Verify preset inference from active shader list (both array and `;`-delimited string)
        let resolved_paths = portable::resolve_shader_paths(Anime4kPreset::FastCa, &temp_dir);
        assert_eq!(
            portable::infer_preset_from_shaders(&resolved_paths),
            Some(Anime4kPreset::FastCa)
        );
        let semicolon_val = json!(resolved_paths.join(";"));
        let parsed_semi = parse_glsl_shaders_value(&semicolon_val);
        assert_eq!(parsed_semi.len(), 6);
        assert_eq!(
            portable::infer_preset_from_shaders(&parsed_semi),
            Some(Anime4kPreset::FastCa)
        );

        let clr_cmds = shader_preset_ipc_commands(Anime4kPreset::Off, &temp_dir);
        assert_eq!(clr_cmds.len(), 1);
        assert_eq!(clr_cmds[0][2], "clr");

        let _ = std::fs::remove_dir_all(&temp_dir);

        let crop_cmds = zoom_mode_ipc_commands(VideoZoomMode::Crop);
        assert_eq!(crop_cmds.len(), 2);
        assert_eq!(crop_cmds[1][2], json!(1.0));
    }

    #[test]
    fn test_cli_builder_and_legacy_mode_migration() {
        let migrated: PlayerMode =
            serde_json::from_str(r#""external_mpv""#).expect("migrate legacy external_mpv");
        assert_eq!(migrated, PlayerMode::EmbeddedOsd);
        assert_eq!(
            serde_json::to_string(&migrated).expect("serialize"),
            r#""embedded_osd""#
        );

        let settings = AppSettings::default();
        let mut headers = HashMap::new();
        headers.insert("X-Emby-Token".to_string(), "tok_123".to_string());
        let portable_dir = Path::new(r"D:\app\portable_config");

        let embedded_args = build_mpv_cli_args(&MpvCliBuildParams {
            player_mode: PlayerMode::EmbeddedOsd,
            portable_config_dir: portable_dir,
            ipc_pipe_name: r"\\.\pipe\emby_mpv_s1",
            stream_url: "http://127.0.0.1:8096/emby/Videos/1/original.mkv",
            title: "Test Movie",
            start_seconds: 42.5,
            mapped_aid: Some(Some(2)),
            mapped_sid: Some(None),
            external_subtitles: &[],
            request_headers: &headers,
            settings: &settings,
            osd_bounds: Some((100, 50, 1280, 720)),
        });

        assert!(embedded_args.contains(&r"--config-dir=D:\app\portable_config".to_string()));
        assert!(embedded_args.contains(&r"--input-ipc-server=\\.\pipe\emby_mpv_s1".to_string()));
        assert!(embedded_args.contains(&"--http-header-fields=X-Emby-Token: tok_123".to_string()));
        assert!(embedded_args.contains(&"--start=42.500".to_string()));
        assert!(embedded_args.contains(&"--aid=2".to_string()));
        assert!(embedded_args.contains(&"--sid=no".to_string()));
        assert!(embedded_args.contains(&"--volume-max=150".to_string()));
        assert!(embedded_args.contains(&"--osc=no".to_string()));
        assert!(embedded_args.contains(&"--no-border".to_string()));
        assert!(embedded_args.contains(&"--title-bar=no".to_string()));
        assert!(embedded_args.contains(&"--title=".to_string()));
        assert!(embedded_args.contains(&"--focus-on=never".to_string()));
        assert!(embedded_args.contains(&"--geometry=1280x720+100+50".to_string()));
    }

    #[test]
    fn test_playlist_queue_slicing_and_season_episode_parser() {
        let mk_entry = |id: &str, sub: &str| MpvPlaylistEntry {
            item_id: id.to_string(),
            media_source_id: Some(format!("ms_{id}")),
            title: "Ranma 1/2".to_string(),
            sub_title: Some(sub.to_string()),
            year: Some(2024),
            logo_url: None,
            start_position_ticks: Some(0),
            duration_ticks: Some(14_000_000_000),
            audio_stream_index: None,
            subtitle_stream_index: None,
        };

        let queue = vec![
            mk_entry("ep1", "S2E1 - First"),
            mk_entry("ep2", "S2E2 - Second"),
            mk_entry("ep3", "S2E3 - Third"),
            mk_entry("ep4", "S2E4 - Fourth"),
            mk_entry("ep5", "S2E5 - Fifth"),
        ];

        // Starting at index 1 with load count 3 -> returns [ep3, ep4] (2 subsequent slots)
        let sliced = extract_subsequent_playlist_entries(&queue, Some(1), "ep2", 3);
        assert_eq!(sliced.len(), 2);
        assert_eq!(sliced[0].item_id, "ep3");
        assert_eq!(sliced[1].item_id, "ep4");

        // Load count 1 -> returns empty subsequent queue
        let none_sliced = extract_subsequent_playlist_entries(&queue, Some(0), "ep1", 1);
        assert!(none_sliced.is_empty());

        // Season / episode parsing for DandanPlay auto-match
        assert_eq!(
            parse_season_episode_numbers("S2E12 - 加油吧，沐丝！"),
            (Some(2), Some(12))
        );
        assert_eq!(
            parse_season_episode_numbers("第2季 s01e05 标题"),
            (Some(1), Some(5))
        );
        assert_eq!(parse_season_episode_numbers("Movie 2001"), (None, None));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_win32_osd_subclass_blocks_caption_and_clears_redirection() {
        use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows_sys::Win32::Graphics::Gdi::{GetPixel, GetWindowDC, ReleaseDC};
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, GetWindowLongPtrW, RegisterClassExW,
            SendMessageW, SetWindowLongPtrW, SetWindowTextW, CS_HREDRAW, CS_OWNDC, CS_VREDRAW,
            GWL_STYLE, WM_NCACTIVATE, WM_NCCALCSIZE, WNDCLASSEXW, WS_CAPTION, WS_CLIPSIBLINGS,
            WS_EX_APPWINDOW, WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP,
            WS_SYSMENU, WS_THICKFRAME,
        };

        unsafe extern "system" fn mock_tao_wndproc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            if msg == WM_NCCALCSIZE {
                return 0;
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }

        unsafe {
            let class_name: Vec<u16> = "EmbyvTaoFramelessTestCls\0".encode_utf16().collect();
            let title: Vec<u16> = "相反的你和我\0".encode_utf16().collect();
            let wc = WNDCLASSEXW {
                cbSize: core::mem::size_of::<WNDCLASSEXW>() as u32,
                style: CS_HREDRAW | CS_VREDRAW | CS_OWNDC,
                lpfnWndProc: Some(mock_tao_wndproc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: core::ptr::null_mut(),
                hIcon: core::ptr::null_mut(),
                hCursor: core::ptr::null_mut(),
                hbrBackground: core::ptr::null_mut(),
                lpszMenuName: core::ptr::null(),
                lpszClassName: class_name.as_ptr(),
                hIconSm: core::ptr::null_mut(),
            };
            let _ = RegisterClassExW(&wc);

            let tao_initial_style = WS_CAPTION
                | WS_CLIPSIBLINGS
                | WS_SYSMENU
                | WS_THICKFRAME
                | WS_MINIMIZEBOX
                | WS_MAXIMIZEBOX;
            let hwnd = CreateWindowExW(
                WS_EX_WINDOWEDGE | WS_EX_APPWINDOW,
                class_name.as_ptr(),
                title.as_ptr(),
                tao_initial_style,
                100,
                100,
                640,
                360,
                core::ptr::null_mut(),
                core::ptr::null_mut(),
                core::ptr::null_mut(),
                core::ptr::null(),
            );
            assert!(!hwnd.is_null(), "CreateWindowExW failed");

            let hwnd_isize = hwnd as isize;
            win32::install_osd_frameless_subclass_on_ui_thread(hwnd_isize);

            // Attempt to restore WS_CAPTION (simulating tao's apply_diff / set_fullscreen)
            let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, (tao_initial_style as i32) as isize);
            let _ = SetWindowTextW(hwnd, title.as_ptr());
            let _ = SendMessageW(hwnd, WM_NCACTIVATE, 0, 0);
            let _ = SendMessageW(hwnd, WM_NCACTIVATE, 1, 0);

            let final_style = (GetWindowLongPtrW(hwnd, GWL_STYLE) as usize) as u32;
            assert_eq!(
                final_style & WS_CAPTION,
                0,
                "WM_STYLECHANGING subclass must prevent WS_CAPTION from ever being re-applied"
            );
            assert_ne!(
                final_style & WS_POPUP,
                0,
                "osd_hwnd must remain WS_POPUP"
            );

            let hdc = GetWindowDC(hwnd);
            if !hdc.is_null() {
                let px = GetPixel(hdc, 60, 15);
                let _ = ReleaseDC(hwnd, hdc);
                // GetPixel returns 0x00000000 (transparent black) or CLR_INVALID (0xFFFFFFFF) if hidden offscreen
                assert!(
                    px == 0 || px == 0xFFFF_FFFF,
                    "expected zero caption pixels at y=15, got 0x{px:08X}"
                );
            }

            let _ = DestroyWindow(hwnd);
        }
    }
}
