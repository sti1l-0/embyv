# Emby + mpv Desktop Media Client MVP — Architecture & Module Contract

> Companion specifications:
> - Product & Mockup Specs: `00_设计稿说明.md`, `01_功能设计说明.md`, `manifest.json` (`01_home.png` – `62_player_stats.png`)
> - UI Pixel Blueprint: `DESIGN_SPEC_MVP.md` (authored by `ui-spec`)
> - Emby REST & Dual-Mode mpv Blueprint: `PROTOCOL_AND_MPV_SPEC.md` + `portable_config/` (authored by `mpv-emby-spec`)

---

## 1. Host Toolchain & Environment

Inspected on this Windows machine (PowerShell 5.1 — always chain commands with `;`, never `&&`):

| Tool | Version / Status | Notes |
|---|---|---|
| OS / Shell | Windows · PowerShell 5.1 | Use `;` instead of `&&` |
| `rustc` | `1.100.0 (0ef1bc386 2026-11-09)` | Edition 2021 crate in `src-tauri/` |
| `cargo` | `1.100.0 (3acc79c0c 2026-11-05)` | `@tauri-apps/cli` (`npx tauri`) drives dev/build |
| `node` | `v26.13.1` | ESM Vite 6 + TypeScript 5.7 |
| `npm` | `11.20.0` | `pnpm` is not installed; use `npm` |
| `mpv` | Not pre-installed on system `PATH` | `config_detect_mpv` probes custom path, `PATH`, Scoop, Winget, Chocolatey, and `Program Files`; Settings provides manual `mpv.exe` file picker |

---

## 2. Directory Layout & Phase 2 Strict Ownership Boundaries

Every Phase 2 worker operates inside isolated directories so parallel implementation never causes merge/edit collisions. All `#[tauri::command]` handlers are **already wired** in `src-tauri/src/lib.rs`, and all top-level routes are **already wired** in `src/App.tsx`.

```text
desktop-media-client-ui-spec/
├── ARCHITECTURE.md                  # [Frozen] Architecture, ownership & IPC contracts
├── DESIGN_SPEC_MVP.md               # [Read-Only in Phase 2] Pixel UI spec (`ui-spec`)
├── PROTOCOL_AND_MPV_SPEC.md         # [Read-Only in Phase 2] Emby REST + mpv IPC spec (`mpv-emby-spec`)
├── portable_config/                 # [Owned by mpv-emby-spec] Dedicated mpv Lua/GLSL/conf folder
├── package.json / vite.config.ts    # [Frozen] Frontend build & Tailwind CSS v4 setup
├── index.html                       # [Frozen] Dark canvas + `.player-osd-transparent` support
├── src/
│   ├── types/                       # [Frozen Contract] Shared TS DTOs mirroring Rust `camelCase` serde
│   │   ├── emby.ts                  # Emby servers, views, items, streams, queries, playback info
│   │   ├── player.ts                # Dual-mode mpv requests, live state, Anime4K/zoom enums, stats, events
│   │   ├── settings.ts              # AppSettings, MpvDetectionResult, AppPathsInfo, defaults
│   │   ├── navigation.ts            # Stack route union (`AppRoute`) & `AppIpcError`
│   │   └── index.ts
│   ├── services/                    # [Frozen Contract] Typed Tauri `invoke` & `listen` wrappers
│   │   ├── configApi.ts             # Settings, mpv path detection, `portable_config` folder opener
│   │   ├── embyApi.ts               # All 17 `emby_*` Tauri IPC calls
│   │   ├── mpvApi.ts                # All 15 `mpv_*` Tauri IPC calls + `mpv://*` event listeners
│   │   ├── embyImages.ts            # Synchronous `buildEmbyImageUrl`, `resolvePosterUrl`, `resolveBackdropUrl`, `resolveLogoUrl`
│   │   └── index.ts
│   ├── lib/
│   │   └── format.ts                # Ticks <-> seconds, clock/Chinese runtime, bitrate, bytes, `cn()`
│   ├── stores/
│   │   └── AppStore.tsx             # Stack router (`pushRoute`, `popRoute`, `replaceRoute`), active server, settings, active player session
│   ├── styles/
│   │   └── globals.css              # Tailwind v4 `@theme` tokens (`#0B1118`, `#141920`, `#262B31`, etc.)
│   ├── components/
│   │   ├── shell/                   # [Phase 2: ui-browse] Frameless AppBar, Server Panel, Add Server Modal
│   │   └── media/                   # [Phase 2: ui-browse] Shared PosterCard, ContinueCard, EmptyState, Badges
│   ├── pages/
│   │   ├── Home/                    # [Phase 2: ui-browse] Home Library Views, Continue Watching, Movies/TV rows, Favorites
│   │   ├── Library/                 # [Phase 2: ui-browse] 7-col Library Grid, 12-item Sort Dropdown, Filter Panel
│   │   ├── Search/                  # [Phase 2: ui-browse] Instant Search, Type Chips, Results Grid
│   │   ├── Detail/                  # [Phase 2: ui-detail] MovieDetailPage & SeriesDetailPage (Hero, Logo, Version/Audio/Sub selectors, Seasons/Episodes, Cast, MediaInfo cards)
│   │   ├── Settings/                # [Phase 2: ui-player-settings] 190px Sidebar Settings (Player Mode toggle, mpv.exe picker, Open portable_config, hwdec, Network/SSL)
│   │   └── Player/                  # [Phase 2: ui-player-settings] Built-in Custom Dark OSD (`55-62`: Scrubber, Transport, Tracks, Zoom, Anime4K, Subtitle Tuning, Stats Overlay)
│   ├── App.tsx                      # [Frozen Shell] Route dispatcher + `?window=player` dedicated OSD mode
│   └── main.tsx
└── src-tauri/
    ├── Cargo.toml                   # [Frozen] tauri v2, opener, dialog, reqwest(rustls-tls), tokio(full), windows-sys, uuid, thiserror
    ├── tauri.conf.json              # [Frozen] 1280x776 frameless (`decorations: false`, min 1024x640, `csp: null`)
    ├── capabilities/default.json    # [Frozen] Grants window/event/opener/dialog permissions to `["main", "player*"]`
    └── src/
        ├── lib.rs                   # [Frozen] Initializes `AppState` & registers all 38 Tauri commands
        ├── main.rs                  # [Frozen] Binary entrypoint
        ├── error.rs                 # [Frozen] `AppError` -> `{ code: string, message: string }`
        ├── state.rs                 # [Frozen] `AppState { config, emby, mpv }`
        ├── config/                  # [Working Baseline / Extensible by rust-mpv] `settings.json`, `portable_config` resolver, `mpv.exe` detector
        ├── emby/                    # [Phase 2: rust-emby] Emby auth, `servers.json`, browse/search/detail/episodes, PlaybackInfo & progress reporting
        └── mpv/                     # [Phase 2: rust-mpv] Dual-mode `mpv.exe` spawner, Win32/OSD window sync, Named Pipe JSON IPC, Emby progress loop
```

### Phase 2 Ownership Summary Table

| Phase 2 Role | Exclusive Write Scope | Must NOT Modify |
|---|---|---|
| `rust-emby` | `src-tauri/src/emby/**` | `src-tauri/src/mpv/**`, `src-tauri/src/lib.rs`, `src/**` |
| `rust-mpv` | `src-tauri/src/mpv/**` (may read `state.config` & `state.emby`; minor `config/` additions only if needed) | `src-tauri/src/emby/**`, `src-tauri/src/lib.rs`, `src/**` |
| `ui-browse` | `src/components/shell/**`, `src/components/media/**`, `src/pages/Home/**`, `src/pages/Library/**`, `src/pages/Search/**` | `src/pages/Detail/**`, `src/pages/Player/**`, `src/pages/Settings/**`, `src-tauri/**` |
| `ui-detail` | `src/pages/Detail/**` | `src/pages/Home/**`, `src/pages/Library/**`, `src/pages/Player/**`, `src-tauri/**` |
| `ui-player-settings` | `src/pages/Player/**`, `src/pages/Settings/**` | `src/pages/Home/**`, `src/pages/Detail/**`, `src-tauri/**` |

---

## 3. Windowing & Dual-Mode `mpv` Architecture

### 3.1 Main Window (`label: "main"`)
- Configured in `src-tauri/tauri.conf.json`:
  - Logical dimensions: **`1280 × 776`** (matches `1600 × 970` design mockups at 125% DPI scale), minimum `1024 × 640`.
  - Frameless (`"decorations": false`), background `#0B1118`, `"csp": null` (allows loading images/streams directly from user LAN/NAS HTTP/HTTPS Emby endpoints).
  - Custom titlebar in `src/components/shell/AppTitleBar.tsx` uses `data-tauri-drag-region` and `@tauri-apps/api/window` (`minimize`, `toggleMaximize`, `close`).

### 3.2 Dual-Mode `mpv` Playback (`PlayerMode`)
Both modes **always pass `--config-dir=<portable_config_dir>`** and `--input-ipc-server=\\.\pipe\emby_mpv_<sessionId>` so users' custom `.lua` scripts, Anime4K `.glsl` shaders, and `mpv.conf` work identically in both modes:

1. **`embedded_osd` ("内置自绘 OSD 模式", default)**:
   - Displays the custom dark React OSD (`src/pages/Player/PlayerOsdView.tsx`, matching mockups `55`–`62`) while `mpv.exe` renders video hardware-accelerated (`hwdec=auto-safe`, `vo=gpu-next`) underneath.
   - **Pre-wired Dedicated Transparent Overlay Window Support**:
     - `src/App.tsx` automatically detects `?window=player` (`WebviewUrl::App("index.html?window=player".into())`), adds `html.player-osd-transparent` (`background: transparent !important`), and mounts `<PlayerOsdView />`.
     - `src-tauri/capabilities/default.json` already authorizes `"windows": ["main", "player*"]`, so `rust-mpv` can create a transparent borderless `WebviewWindow` (e.g. label `"player-osd"`) synced over a borderless `mpv.exe` window (or child HWND `--wid` architecture as specified in `PROTOCOL_AND_MPV_SPEC.md`) with zero capability/config changes!
     - Alternatively, in-window OSD state is also supported via `AppStore.activePlayerSession`.

2. **`external_mpv` ("原生独立 mpv 窗口模式")**:
   - Launches native standalone `mpv.exe` window with `--config-dir=<portable_config_dir>`, `--start=<sec>`, `--aid`, `--sid`, `--http-header-fields=X-Emby-Token: ...`, and `--input-ipc-server=\\.\pipe\emby_mpv_<sessionId>`.
   - Rust connects to the Windows Named Pipe (`tokio::net::windows::named_pipe::ClientOptions`), observes `time-pos`, `duration`, `pause`, `eof-reached`, and automatically reports `Sessions/Playing`, `Sessions/Playing/Progress` (every 10s + pause/seek), and `Sessions/Playing/Stopped` back to Emby via `state.emby`.

### 3.3 Cross-Module Rust Contract (`mpv` -> `emby`)
Inside `src-tauri/src/emby/mod.rs`, `EmbyState` exposes public async methods for `rust-mpv` to call directly from background tokio tasks:
- `state.emby.get_active_server().await -> Option<EmbyServerAccount>`
- `state.emby.resolve_playback_source(req, ignore_ssl).await -> AppResult<ResolvedPlaybackSource>`
- `state.emby.report_playing(payload, ignore_ssl).await -> AppResult<()>`
- `state.emby.report_progress(payload, ignore_ssl).await -> AppResult<()>`
- `state.emby.report_stopped(payload, ignore_ssl).await -> AppResult<()>`

---

## 4. Tauri IPC Command Reference (`invoke(...)`)

All commands return `Result<T, AppError>`, where errors serialize as `{ code: string, message: string }`.
All DTO fields serialize in **`camelCase`**. Frontend code should call the pre-built wrappers in `src/services/{configApi,embyApi,mpvApi}.ts`.

### 4.1 `config` Module (`src-tauri/src/config/commands.rs` — Implemented & Ready)

| Command | JS Args (`camelCase`) | Return Type (`src/types/settings.ts`) | Description |
|---|---|---|---|
| `config_get_settings` | `{}` | `AppSettings` | Returns persisted settings (or defaults from `01_功能设计说明.md` §8) |
| `config_save_settings` | `{ settings: AppSettings }` | `AppSettings` | Writes `settings.json` atomically and updates memory state |
| `config_reset_settings` | `{}` | `AppSettings` | Restores default `AppSettings` |
| `config_detect_mpv` | `{ customPath?: string \| null }` | `MpvDetectionResult` | Detects `mpv.exe` & probes `mpv --version` |
| `config_get_paths` | `{}` | `AppPathsInfo` | Returns `appDataDir`, `portableConfigDir`, `logsDir`, `cacheDir`, `settingsFile`, `serversFile` |
| `config_open_portable_config` | `{}` | `string` | Ensures `portable_config` exists and opens it in `explorer.exe` |

### 4.2 `emby` Module (`src-tauri/src/emby/commands.rs` — Owned by `rust-emby`)

| Command | JS Args (`camelCase`) | Return Type (`src/types/emby.ts`) | Emby REST Endpoint |
|---|---|---|---|
| `emby_ping_server` | `{ serverUrl: string, ignoreSsl?: boolean \| null }` | `PublicServerInfo` | `GET /System/Info/Public` |
| `emby_login` | `{ request: EmbyLoginRequest }` | `EmbyServerAccount` | `POST /Users/AuthenticateByName` (saves `servers.json` & sets active) |
| `emby_get_servers` | `{}` | `ServersSnapshot` | Local `servers.json` snapshot (`{ activeServerId, servers }`) |
| `emby_switch_server` | `{ serverId: string }` | `EmbyServerAccount` | Switches `activeServerId` in `servers.json` |
| `emby_remove_server` | `{ serverId: string }` | `ServersSnapshot` | Removes server entry from `servers.json` |
| `emby_get_views` | `{}` | `EmbyLibraryView[]` | `GET /Users/{UserId}/Views` (+ up to 4 `previewPosters` per library) |
| `emby_get_resume_items` | `{ limit?: number, parentId?: string \| null }` | `EmbyItem[]` | `GET /Users/{UserId}/Items/Resume` |
| `emby_get_latest_items` | `{ parentId?: string \| null, includeItemTypes?: string \| null, limit?: number }` | `EmbyItem[]` | `GET /Users/{UserId}/Items/Latest` |
| `emby_get_items` | `{ query: EmbyItemsQuery }` | `EmbyItemsResult` | `GET /Users/{UserId}/Items` (pagination, 12 sort modes, filters) |
| `emby_search` | `{ query: EmbySearchQuery }` | `EmbyItemsResult` | `GET /Users/{UserId}/Items?Recursive=true&SearchTerm=...` |
| `emby_get_genres` | `{ parentId?: string \| null, includeItemTypes?: string \| null }` | `EmbyFilterTag[]` | `GET /Genres` |
| `emby_get_item_detail` | `{ itemId: string }` | `EmbyItem` | `GET /Users/{UserId}/Items/{ItemId}` (full MediaSources, Streams, People, Chapters, ProviderIds) |
| `emby_get_seasons` | `{ seriesId: string }` | `EmbyItem[]` | `GET /Shows/{SeriesId}/Seasons` |
| `emby_get_episodes` | `{ seriesId: string, seasonId?: string \| null }` | `EmbyItem[]` | `GET /Shows/{SeriesId}/Episodes` |
| `emby_toggle_favorite` | `{ itemId: string, favorite: boolean }` | `EmbyUserData` | `POST` / `DELETE /Users/{UserId}/FavoriteItems/{Id}` |
| `emby_toggle_played` | `{ itemId: string, played: boolean }` | `EmbyUserData` | `POST` / `DELETE /Users/{UserId}/PlayedItems/{Id}` |
| `emby_get_playback_info` | `{ request: PlaybackInfoRequest }` | `ResolvedPlaybackSource` | `POST /Items/{Id}/PlaybackInfo` (DirectPlay / DirectStream / Transcode + external sub URLs) |
| `emby_report_playing` | `{ payload: PlaybackProgressPayload }` | `void` | `POST /Sessions/Playing` |
| `emby_report_progress` | `{ payload: PlaybackProgressPayload }` | `void` | `POST /Sessions/Playing/Progress` |
| `emby_report_stopped` | `{ payload: PlaybackStoppedPayload }` | `void` | `POST /Sessions/Playing/Stopped` |

### 4.3 `mpv` Module (`src-tauri/src/mpv/commands.rs` — Owned by `rust-mpv`)

| Command | JS Args (`camelCase`) | Return Type (`src/types/player.ts`) | Description |
|---|---|---|---|
| `mpv_play` | `{ request: MpvPlayRequest }` | `MpvSessionInfo` | Starts playback in `embedded_osd` or `external_mpv` mode with `--config-dir=<portable_config>`, Named Pipe IPC, start ticks, tracks, and Emby progress loop |
| `mpv_stop` | `{}` | `void` | Stops mpv, reports `Sessions/Playing/Stopped`, closes OSD overlay / restores main window |
| `mpv_set_pause` | `{ paused: boolean }` | `void` | Sets mpv `pause` property via JSON IPC |
| `mpv_toggle_pause` | `{}` | `boolean` | Toggles `pause` and returns new `paused` state |
| `mpv_seek` | `{ seconds: number, relative?: boolean }` | `void` | Seeks absolute (`seek <sec> absolute`) or relative (`seek <sec> relative`) |
| `mpv_set_volume` | `{ volume: number, muted?: boolean \| null }` | `void` | Updates `volume` (`0..100`) and optional `mute` |
| `mpv_set_speed` | `{ speed: number }` | `void` | Updates playback `speed` (`0.5` – `2.5+`) |
| `mpv_set_tracks` | `{ audio?: TrackSelection \| null, subtitle?: TrackSelection \| null, secondarySubtitle?: TrackSelection \| null }` | `void` | Switches `aid`, `sid`, `secondary-sid` (`off` / `auto` / `{ kind: "id", id }`) |
| `mpv_set_zoom_mode` | `{ mode: VideoZoomMode }` | `void` | Switches `fit` (适应屏幕), `stretch` (拉伸), `crop` (裁剪) |
| `mpv_set_shader_preset` | `{ preset: Anime4kPreset }` | `void` | Applies `change-list glsl-shaders set ...` from `portable_config/shaders/` (`off` + 6 HQ + 6 Fast) |
| `mpv_set_subtitle_style` | `{ overrides: SubtitleRuntimeOverrides }` | `void` | Live updates subtitle delay, size, pos, scale, and ASS override (`59`–`60`) |
| `mpv_toggle_fullscreen` | `{}` | `boolean` | Toggles fullscreen state of active player window and returns new fullscreen bool |
| `mpv_get_state` | `{}` | `MpvPlayerState \| null` | Snapshot of current playback state |
| `mpv_get_stats` | `{}` | `MpvStatsSnapshot \| null` | Full kernel playback diagnostics for `62_player_stats.png` |
| `mpv_command` | `{ args: unknown[] }` | `unknown` | Generic escape-hatch sending `{ "command": args }` over mpv JSON IPC |

---

## 5. Tauri Event Payloads (`mpv://...`)

Emitted via `app_handle.emit(...)` from `src-tauri/src/mpv/` and consumed via `mpvApi.on*(...)` in `src/services/mpvApi.ts`:

| Event Constant (`MPV_EVENTS`) | Event String | Payload Type (`src/types/player.ts`) | Emission Cadence |
|---|---|---|---|
| `SESSION_STARTED` | `"mpv://session-started"` | `MpvSessionInfo` | Once when `mpv.exe` IPC pipe connects |
| `STATE_CHANGED` | `"mpv://state-changed"` | `MpvPlayerState` | Throttled ~5–10 Hz on `time-pos` / `pause` / `volume` / `speed` / bitrate changes |
| `TRACKS_CHANGED` | `"mpv://tracks-changed"` | `MpvTrackItem[]` | When `track-list` or active `aid`/`sid` changes |
| `STATS_UPDATED` | `"mpv://stats-updated"` | `MpvStatsSnapshot` | ~1 Hz while stats overlay is active or on demand |
| `EPISODE_CHANGED` | `"mpv://episode-changed"` | `MpvEpisodeChangedPayload` | When pre-mounted `mpv` playlist advances (`playlist-pos` change via `<` / `>` or EOF) |
| `EPISODE_ENDED` | `"mpv://episode-ended"` | `MpvEndedPayload` | Once when playback ends (`reason: "eof" \| "stop" \| "quit" \| "error"`), enabling Series auto-next |
| `ERROR` | `"mpv://error"` | `MpvErrorPayload` | On `mpv.exe` launch failure, pipe disconnect error, or stream load error |

---

## 6. Iteration 2 Extensions & Wave 2 Ownership Matrix

All **57 `#[tauri::command]` handlers** are pre-wired in `src-tauri/src/lib.rs`, and all routes (`person-detail`, `collections`, `collection-detail`) are pre-wired in `src/App.tsx`.

### 6.1 Pre-Cached Rust Crates & Host Utilities (Offline-Ready)
- `tauri = { version = "2", features = ["tray-icon"] }` (`TrayIconBuilder` + `muda` menu already cached in `Cargo.lock`)
- `windows-sys = "0.59"` features: `Win32_Foundation`, `Win32_UI_WindowsAndMessaging`, `Win32_UI_Input_KeyboardAndMouse` (`RegisterHotKey` / `UnregisterHotKey`), `Win32_UI_Shell`, `Win32_Graphics_Gdi`, `Win32_System_Threading`, `Win32_Storage_FileSystem`
- `quick-xml = "0.42"`, `flate2 = "1"`, `base64 = "0.22"`, `sha2 = "0.11"`, `futures-util = "0.3"`
- Host archive extraction: `C:\Windows\System32\tar.exe` (`bsdtar 3.8.9` with `libarchive` + `liblzma` + `libzstd`) natively extracts `.zip`, `.7z`, and `.tar.xz` with `CREATE_NO_WINDOW` (`0x0800_0000`).

### 6.2 Iteration 2 New Commands & Events

| Module | Commands / Lifecycle Hooks | Events / Notes |
|---|---|---|
| `src-tauri/src/mpv/**` | `MpvPlayRequest.playlistQueue` + `initialPlaylistIndex` + `externalAssSubtitles`; `MpvPlayerState.{playlistPos, playlistCount}` | Emits `"mpv://episode-changed"` (`MpvEpisodeChangedPayload`) on `playlist-pos` transition while reporting per-episode `Stopped` -> `Playing` -> `Progress` to Emby |
| `src-tauri/src/danmaku/**` | `danmaku_auto_match`, `danmaku_search`, `danmaku_load_episode`, `danmaku_parse_xml`, `danmaku_render_ass` | Stores generated `.ass` files in `<cacheDir>/danmaku/` for `external_mpv` sync; frontend Canvas renders `DanmakuComment[]` in `embedded_osd` (`src/services/danmakuApi.ts`) |
| `src-tauri/src/emby/**` | `emby_get_person_items`, `emby_get_collections`, `emby_get_collection_items` (implemented), `emby_get_trickplay_preview` (`TrickplayPreviewResult`: `sprite` / `image` / `none`) | Supports Emby Trickplay tile sprites, Roku `.bif` byte-range frame extraction (`dataUri`), and chapter image fallback |
| `src-tauri/src/config/**` + `scripts/` | `config_download_mpv`, `config_get_portable_status`, `config_set_portable_mode` + `scripts/package-portable.ps1` (`npm run package:portable`) | Emits `"config://mpv-download-progress"` (`MpvDownloadProgressPayload`); `portable.mode` marker switches data root to `<exe_dir>/data` |
| `src-tauri/src/system/**` | `system_update_boss_key`, `system_hide_to_tray`, `system_restore_from_tray`, `system_quit_app` + pre-wired `setup_system_integration(app, state)` & `handle_window_event(window, event)` hooks in `lib.rs` | Emits `"system://boss-key-triggered"` and `"system://tray-restore"` (`src/services/systemApi.ts`) |
| `src/pages/Person/**` & `src/pages/Collections/**` | `PersonDetailPage` (`24`–`25`), `CollectionsPage` (`31`), `CollectionDetailPage` (`32`) | Pre-wired in `src/App.tsx` and `src/types/navigation.ts` |

---

## 7. Build & Verification Commands

In PowerShell 5.1 (workspace root `d:\User\Desktop\desktop-media-client-ui-spec`):

```powershell
# Frontend typecheck & production bundle (works inside sandbox)
npm run build

# Rust Tauri v2 backend compilation check (< 5s inside sandbox with --offline!)
cargo check --offline --manifest-path src-tauri/Cargo.toml
```
