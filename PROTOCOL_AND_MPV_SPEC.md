# Emby REST Protocol & Windows Dual-Mode mpv Engine Specification

> **Owner**: `mpv-emby-spec`  
> **Target Stack**: Tauri v2 (`rustc` + `tokio` + `reqwest` + `windows-sys 0.59`) + React/TypeScript on Windows 10/11  
> **Aligned Contracts**: `src/types/emby.ts`, `src/types/player.ts`, `src/types/settings.ts`, `src/services/embyApi.ts`, `src/services/mpvApi.ts`

---

## 0. Host Machine Audit & `mpv.exe` Discovery Specification

### 0.1 Current Host Machine Audit Result
During environment inspection on this Windows host:
- `where.exe mpv` / `where.exe mpv.com`: **Not found**
- `%USERPROFILE%\scoop\apps\mpv\current\mpv.exe`: **Not found**
- `%LOCALAPPDATA%\Microsoft\WinGet\Packages\**` & `Links\mpv.exe`: **Not found**
- `C:\ProgramData\chocolatey\bin\mpv.exe`: **Not found**
- `C:\Program Files\mpv\mpv.exe` / `C:\Program Files (x86)\mpv\mpv.exe`: **Not found**
- Registry `HKLM` / `HKCU` `SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\mpv.exe`: **Not found**

### 0.2 Mandatory Rust `mpv` Discovery & Graceful Fallback Rules
Because `mpv.exe` is not pre-installed globally on this machine, `src-tauri/src/config/` and `src-tauri/src/mpv/` **must never panic or crash** when `mpv.exe` is absent. Implement `detect_mpv_binary(custom_path: &str) -> MpvDetectionResult` in strict priority order:

1. **User-Configured Path**: `settings.player.mpvPath` (if non-empty and `Path::is_file()`).
2. **Bundled / Portable Sidecar Paths** (relative to executable dir and workspace root):
   - `<exe_dir>/mpv/mpv.exe`
   - `<exe_dir>/mpv.exe`
   - `<workspace_root>/mpv/mpv.exe`
3. **System `PATH` Lookup**: Search each entry in `std::env::var_os("PATH")` for `mpv.exe` (prefer `mpv.exe` over console wrapper `mpv.com` to avoid spawning a console window).
4. **Standard Windows Package Manager Locations**:
   - `%USERPROFILE%\scoop\apps\mpv\current\mpv.exe`
   - `%USERPROFILE%\scoop\shims\mpv.exe`
   - `%LOCALAPPDATA%\Microsoft\WinGet\Links\mpv.exe`
   - `C:\ProgramData\chocolatey\bin\mpv.exe`
   - `C:\Program Files\mpv\mpv.exe`
   - `D:\mpv\mpv.exe` / `D:\Software\mpv\mpv.exe`
5. **Version Verification**: When a binary is found, execute `mpv.exe --version` with `.creation_flags(0x08000000)` (`CREATE_NO_WINDOW`) and a 3-second timeout, extracting the first line (e.g., `mpv v0.39.0 ...`) into `MpvDetectionResult.version`.
6. **Missing-Binary UX**: If `found == false` when `mpv_play` is invoked, return a structured `AppError` and emit `mpv://error` with `code: "MPV_NOT_FOUND"` so the UI prompts the user to select `mpv.exe` in **Settings → 外部播放器 / 播放配置** (`tauri-plugin-dialog` file picker) or drop `mpv.exe` into `./mpv/mpv.exe`.

---

## Part A — Emby REST API Exact Specification

### A.1 Base URL Normalization & Self-Signed TLS Handling

1. **URL Normalization (`normalize_emby_base_url`)**:
   - Accept raw `host` (`192.168.1.10`, `http://nas.local:8096`, `https://emby.domain.com/emby`), optional `port`, `useHttps`, and optional `basePath`.
   - Strip trailing slashes. If no scheme is present, prepend `https://` when `useHttps == true` or `port == 8920`, else `http://`.
   - Append `:port` only if `port` is explicitly provided and not already present in `host`.
   - **Critical `/emby` Prefix Probe**: Notice `src/services/embyImages.ts` constructs image URLs directly as `${server.serverUrl}/Items/{id}/Images/...`. Standard Emby 4.x exposes REST under `/emby` (and optionally aliases `/`). During `emby_ping_server` / `emby_login`:
     - First probe `GET {candidate}/emby/System/Info/Public` (unless `candidate` already ends with `/emby`). If HTTP 200 JSON with `"Id"`, lock `serverUrl = "{candidate}/emby"`.
     - Otherwise fallback to `GET {candidate}/System/Info/Public`. If HTTP 200, lock `serverUrl = "{candidate}"` (covers Jellyfin and custom root proxies).
2. **`reqwest::Client` Builder**:
   - Build per-settings client with `danger_accept_invalid_certs(settings.network.ignoreSsl)` (default `true` for home NAS self-signed certs), `gzip(true)`, connect timeout `10s`, request timeout `20s`.
   - Respect `settings.network.proxyMode`: `"direct"` -> `reqwest::Proxy::no_proxy()`, `"manual"` -> `reqwest::Proxy::all(&proxy_address)`, `"system"` -> default system proxy behavior.

### A.2 Authentication & Required Request Headers

Every HTTP request to Emby must include `X-Emby-Authorization`:

```http
Accept: application/json
Content-Type: application/json
X-Emby-Authorization: Emby UserId="<user_id_or_empty>", Client="Emby Media Client", Device="<windows_computer_name>", DeviceId="<persistent_uuid_v4>", Version="0.1.0"
X-Emby-Token: <access_token>
```

- **Pre-login requests** (`System/Info/Public`, `Users/AuthenticateByName`): Omit `X-Emby-Token` and pass `UserId=""` inside `X-Emby-Authorization`.
- **`DeviceId` Persistence**: Generate a UUID v4 once per server account (or once per installation in `AppSettings` / `servers.json`) and **reuse it across restarts**. Emby tracks `Resume` sessions and active streams per `DeviceId`.
- **Direct Media / Image / Subtitle URLs**: Append `?api_key=<access_token>` in query parameters in addition to passing `--http-header-fields` to `mpv.exe`, because Emby stream/HLS/subtitle endpoints and browser `<img>` tags authenticate via `api_key`.

---

### A.3 Core Endpoints, Parameters & Wire Mapping

> All paths below are relative to the resolved `serverUrl` (e.g., `http://192.168.1.10:8096/emby`).  
> Notice Emby JSON uses **PascalCase** (`AccessToken`, `UserData`, `RunTimeTicks`), whereas our frontend contracts (`src/types/emby.ts`) use **camelCase**. Rust structs in `src-tauri/src/emby/` should deserialize Emby responses with `#[serde(rename_all = "PascalCase")]` (with `#[serde(default)]` on optional vectors/fields!) and map into camelCase IPC DTOs.

#### 1. Public Server Info (Connectivity Check)
- **Endpoint**: `GET /System/Info/Public`
- **Response (`200 OK`)**:
  ```json
  {
    "LocalAddress": "http://192.168.1.10:8096",
    "ServerName": "Home NAS",
    "Version": "4.8.10.0",
    "Id": "8f9d2a1b3c4e5f60718293a4b5c6d7e8",
    "OperatingSystem": "Linux"
  }
  ```

#### 2. User Login by Username & Password
- **Endpoint**: `POST /Users/AuthenticateByName`
- **Request Body**:
  ```json
  {
    "Username": "admin",
    "Pw": "plaintext_password_or_empty_string"
  }
  ```
- **Response (`200 OK`)**:
  ```json
  {
    "User": {
      "Name": "admin",
      "ServerId": "8f9d2a1b3c4e5f60718293a4b5c6d7e8",
      "Id": "c184930291a84bc29f00112233445566",
      "PrimaryImageTag": "a1b2c3d4"
    },
    "SessionInfo": {
      "Id": "session_998877"
    },
    "AccessToken": "d7515a8b9c0e4f128374655647382910",
    "ServerId": "8f9d2a1b3c4e5f60718293a4b5c6d7e8"
  }
  ```
- **Error Mapping**: `401 Unauthorized` -> `"用户名或密码错误"`; `404 Not Found` -> `"服务器路径不正确，请检查端口或路径前缀"`; TLS error -> `"SSL 证书校验失败，可在网络设置开启忽略 SSL"`.

#### 3. User Media Views (Home Top Library Cards)
- **Endpoint**: `GET /Users/{UserId}/Views`
- **Response**: `{ "Items": [ { "Id": "...", "Name": "Movies", "CollectionType": "movies", "ImageTags": { "Primary": "..." }, "ChildCount": 128 } ] }`
- **2x2 Collage Preview Enrichment (`EmbyLibraryView.previewPosters`)**:
  - For views shown on Home (`movies`, `tvshows`, `boxsets`) when `ImageTags.Primary` is absent or to render the 2x2 poster collage (`01_home.png`), Rust can concurrently fetch `GET /Users/{UserId}/Items?ParentId={ViewId}&Recursive=true&IncludeItemTypes=Movie,Series,BoxSet&SortBy=DateCreated&SortOrder=Descending&Limit=4&EnableImageTypes=Primary` and populate up to 4 `{ itemId, imageTag }` entries in `previewPosters`.

#### 4. Continue Watching (Home & Library Resume Tab)
- **Endpoint**: `GET /Users/{UserId}/Items/Resume`
- **Query Params**:
  - `Limit=20`
  - `Recursive=true`
  - `MediaTypes=Video`
  - `ParentId={OptionalViewId}`
  - `EnableImageTypes=Primary,Backdrop,Thumb,Logo`
  - `ImageTypeLimit=1`
  - `Fields=PrimaryImageAspectRatio,BasicSyncInfo,ProductionYear,CommunityRating,OfficialRating,Overview,MediaSources,Chapters,ParentId,SeriesInfo`
- **Response**: `{ "Items": [ ... ], "TotalRecordCount": 5 }`
- **UI Note**: Episode items carry `SeriesName`, `ParentIndexNumber` (Season `S`), `IndexNumber` (Episode `E`), `Name` (Episode title), and `UserData.PlaybackPositionTicks` + `RunTimeTicks` (`progressPercent = PlaybackPositionTicks / RunTimeTicks * 100`).

#### 5. Latest Added Per Library (Home Rows)
- **Endpoint**: `GET /Users/{UserId}/Items/Latest`
- **Query Params**:
  - `ParentId={ViewId}`
  - `Limit=20`
  - `IncludeItemTypes=Movie` (or `Series` depending on `CollectionType`)
  - `EnableImageTypes=Primary,Backdrop,Thumb,Logo`
  - `Fields=PrimaryImageAspectRatio,ProductionYear,CommunityRating,OfficialRating,ChildCount,RecursiveItemCount,UserData`
- **CRITICAL GOTCHA**: Unlike `/Items` and `/Items/Resume`, **`/Users/{UserId}/Items/Latest` returns a top-level JSON Array `[ {...}, {...} ]`**, NOT `{ "Items": [...] }`! Deserialize directly as `Vec<RawEmbyItem>`.

#### 6. Paginated Library Grid, Filters & Global Search
- **Endpoint**: `GET /Users/{UserId}/Items`
- **Standard Fields Constant (`STANDARD_ITEM_FIELDS`)**:
  `PrimaryImageAspectRatio,BasicSyncInfo,ProductionYear,PremiereDate,EndDate,CommunityRating,CriticRating,OfficialRating,Overview,Genres,Tags,Studios,MediaSources,ChildCount,RecursiveItemCount,ParentId,ProviderIds`
- **Query Params Mapping (`EmbyItemsQuery` / `EmbySearchQuery`)**:
  | Frontend Field | Emby Query Param | Values / Notes |
  |---|---|---|
  | `parentId` | `ParentId` | Library View ID or Folder/BoxSet ID |
  | `recursive` | `Recursive` | `true` for All/Resume/Favorites/Search; `false` when browsing direct `Folder` children |
  | `includeItemTypes` | `IncludeItemTypes` | Comma-joined: `Movie`, `Series`, `Episode`, `BoxSet`, `Person`, `Video` |
  | `startIndex` / `limit` | `StartIndex` / `Limit` | Default `0` / `60` |
  | `sortBy` (12 modes) | `SortBy` | Append `,SortName` tie-breaker except for `Random` (e.g., `DateCreated,SortName`). Exact 12 values: `DateCreated`, `SortName`, `CommunityRating`, `CriticRating`, `ProductionYear`, `PremiereDate`, `OfficialRating`, `DatePlayed`, `Runtime`, `Bitrate`, `Size`, `Random` |
  | `sortOrder` | `SortOrder` | `Descending` or `Ascending` |
  | `searchTerm` | `SearchTerm` | URL-encoded search keyword (`300ms` debounce in UI) |
  | `isFavorite` | `IsFavorite` | `true` (or merge into `Filters=IsFavorite`) |
  | `isPlayed` | `IsPlayed` | `true` / `false` |
  | `isResumable` | `Filters` | `IsResumable` |
  | `genres` | `Genres` | Pipe-separated `Action|Sci-Fi` (`\|`) |
  | `tags` | `Tags` | Pipe-separated (`\|`) |
  | `years` | `Years` | Comma-separated `2023,2024` |
  | `studios` | `Studios` | Pipe-separated (`\|`) |
  | `officialRatings` | `OfficialRatings` | Pipe-separated `PG-13|R` |
- **Genres / Tags Aggregation (`emby_get_genres`)**:
  - `GET /Genres?UserId={UserId}&ParentId={ViewId}&IncludeItemTypes={Movie|Series}&Recursive=true&Fields=ItemCounts`

#### 7. Full Item Detail (Movie, Series, Episode, BoxSet, Person)
- **Endpoint**: `GET /Users/{UserId}/Items/{ItemId}`
- **Response**: Single `RawEmbyItem` containing full `MediaSources` (each with `MediaStreams`: video/audio/subtitle codec, profile, bitDepth, videoRange, pixelFormat, width, height, channels, language, displayTitle, isDefault, isExternal), `People` (cast & crew with `Id`, `Name`, `Role`, `Type`, `PrimaryImageTag`), `Chapters` (`StartPositionTicks`, `Name`, `MarkerType`), `Genres`, `Tags` / `TagItems` (note Emby 4.8+ returns both `Tags: Vec<String>` or `TagItems: Vec<{Name, Id}>` — merge both!), `Studios` (`Vec<{Name, Id}>`), `ProviderIds` (`Imdb`, `Tmdb`, `Tvdb`), and `ExternalUrls`.

#### 8. Series Seasons, Episodes & Smart Resume Episode Resolution
- **Seasons**: `GET /Shows/{SeriesId}/Seasons?UserId={UserId}&Fields=BasicSyncInfo,Overview,PrimaryImageAspectRatio`
  - Returns `{ "Items": [ Season1, Season2, ... ] }` (`IndexNumber == 0` is "Specials / 特典", `1..N` are numbered seasons).
- **Episodes**: `GET /Shows/{SeriesId}/Episodes?UserId={UserId}&SeasonId={SeasonId}&Fields=Overview,MediaSources,Chapters,PrimaryImageAspectRatio,UserData`
  - Returns `{ "Items": [ Ep1, Ep2, ... ] }`.
- **Series Hero "Play / Continue Watching" Target Resolution**:
  When user opens Series Detail (`26_series_detail_hero.png`):
  1. Check `GET /Users/{UserId}/Items?ParentId={SeriesId}&Recursive=true&IncludeItemTypes=Episode&Filters=IsResumable&SortBy=DatePlayed&SortOrder=Descending&Limit=1&Fields=MediaSources,Overview`. If non-empty, target that partially-watched episode (`继续播放 mm:ss`).
  2. Else query `GET /Shows/NextUp?UserId={UserId}&SeriesId={SeriesId}&Limit=1&Fields=MediaSources,Overview`. If non-empty, target that next unplayed episode (`播放 SxEy`).
  3. Else fallback to the first episode of the first non-special season (`Season 1, Episode 1`).

#### 9. Favorite & Played State Toggles
- **Mark / Unmark Favorite**:
  - `POST /Users/{UserId}/FavoriteItems/{ItemId}` (empty body) -> returns updated `UserItemDataDto`
  - `DELETE /Users/{UserId}/FavoriteItems/{ItemId}` -> returns updated `UserItemDataDto`
- **Mark / Unmark Played**:
  - `POST /Users/{UserId}/PlayedItems/{ItemId}` -> returns updated `UserItemDataDto`
  - `DELETE /Users/{UserId}/PlayedItems/{ItemId}` -> returns updated `UserItemDataDto`

---

### A.4 Playback Negotiation (`PlaybackInfo`) & DirectPlay / Transcode URL Construction

Before launching `mpv`, `emby_get_playback_info` negotiates the optimal stream and obtains a server-issued `PlaySessionId`:

#### 1. `POST /Items/{ItemId}/PlaybackInfo`
- **Query Params**:
  - `UserId={UserId}`
  - `StartTimeTicks={startTimeTicks}`
  - `AutoOpenLiveStream=true`
  - `MediaSourceId={optional_selected_media_source_id}`
  - `AudioStreamIndex={optional_audio_index}`
  - `SubtitleStreamIndex={optional_sub_index}`
  - `MaxStreamingBitrate={maxBitrate_default_200000000}`
- **Request Body (`DeviceProfile` tailored for desktop `mpv`)**:
  ```json
  {
    "DeviceProfile": {
      "Name": "Desktop mpv DirectPlay Profile",
      "MaxStreamingBitrate": 200000000,
      "MaxStaticBitrate": 200000000,
      "DirectPlayProfiles": [
        {
          "Type": "Video",
          "Container": "mkv,mp4,m4v,webm,avi,mov,ts,m2ts,flv,wmv,mpg,mpeg,ogv",
          "VideoCodec": "hevc,h264,av1,vp9,vp8,mpeg4,mpeg2video,vc1,msmpeg4v3",
          "AudioCodec": "flac,alac,aac,eac3,ac3,truehd,dts,dca,mp3,opus,vorbis,pcm_s16le,pcm_s24le"
        }
      ],
      "TranscodingProfiles": [
        {
          "Type": "Video",
          "Container": "ts",
          "Protocol": "hls",
          "VideoCodec": "h264,hevc",
          "AudioCodec": "aac,eac3,ac3",
          "Context": "Streaming",
          "MaxAudioChannels": "6",
          "MinSegments": 1,
          "BreakOnNonKeyFrames": true
        }
      ],
      "SubtitleProfiles": [
        { "Format": "srt", "Method": "Embed" },
        { "Format": "srt", "Method": "External" },
        { "Format": "subrip", "Method": "Embed" },
        { "Format": "subrip", "Method": "External" },
        { "Format": "ass", "Method": "Embed" },
        { "Format": "ass", "Method": "External" },
        { "Format": "ssa", "Method": "Embed" },
        { "Format": "ssa", "Method": "External" },
        { "Format": "vtt", "Method": "Embed" },
        { "Format": "vtt", "Method": "External" },
        { "Format": "pgssub", "Method": "Embed" },
        { "Format": "dvdsub", "Method": "Embed" }
      ]
    }
  }
  ```

#### 2. Resolving `streamUrl` & `deliveryMethod` from `PlaybackInfoResponse`
Select the matching `MediaSource` (matching `request.mediaSourceId` or `MediaSources[0]`) and `PlaySessionId`:

1. **Priority 1 — DirectPlay (`SupportsDirectPlay == true` or `request.forceDirectPlay == true`)**:
   - `deliveryMethod = "DirectPlay"`
   - Container extension `ext = media_source.container.unwrap_or("mkv")` (if comma-separated like `"mov,mp4,m4a"`, take first segment `"mp4"`).
   - Construct exact DirectPlay URL (matching `62_player_stats.png`!):
     ```text
     {serverUrl}/Videos/{ItemId}/original.{ext}?DeviceId={DeviceId}&MediaSourceId={MediaSource.Id}&PlaySessionId={PlaySessionId}&api_key={AccessToken}
     ```
     *(Fallback if `DirectStreamUrl` is explicitly provided by server and starts with `/`: resolve against server origin; otherwise `/Videos/{ItemId}/original.{ext}` supports full HTTP `Range` byte-seeking in `mpv` with zero transcoding CPU load.)*
2. **Priority 2 — DirectStream / HLS Transcode (`SupportsDirectStream == true` or `SupportsTranscoding == true`)**:
   - `deliveryMethod = if SupportsDirectStream { "DirectStream" } else { "Transcode" }`
   - Use `MediaSource.TranscodingUrl` resolved against server origin (`scheme://host:port` — note `TranscodingUrl` returned by Emby usually starts with `/emby/videos/...` or `/videos/...`, so join with `url::Url::parse(&server_url)?.join(transcoding_url)` to avoid duplicating `/emby`!). Ensure `api_key={AccessToken}` is present in query string.
3. **External Subtitles Extraction (`ExternalSubtitleTrack[]`)**:
   - Filter `MediaSource.MediaStreams` where `Type == "Subtitle" && IsExternal == true`.
   - If `DeliveryUrl` is present on the stream: resolve via `Url::parse(&server_url)?.join(&delivery_url)` and ensure `api_key` query parameter is set.
   - Otherwise construct:
     ```text
     {serverUrl}/Videos/{ItemId}/{MediaSource.Id}/Subtitles/{Stream.Index}/Stream.{codec_ext}?api_key={AccessToken}
     ```
     where `codec_ext` maps `"subrip" -> "srt"`, `"ass" -> "ass"`, `"ssa" -> "ssa"`, `"vtt" -> "vtt"`, default `"srt"`.

#### 3. Mapping Emby `MediaStreams` Index vs `mpv` Track ID (`aid` / `sid`)
> **CRITICAL**: Emby's `MediaStream.Index` is a **global FFmpeg stream index** across all stream types (e.g., Video=`0`, Audio1=`1`, Audio2=`2`, Sub1=`3`, ExternalSub=`4`), whereas `mpv`'s `--aid` / `--sid` are **1-based per-type counters** (`aid=1, 2`, `sid=1, 2, 3`)!
- **Mapping Rule in Rust (`map_emby_stream_to_mpv_id`)**:
  - **Audio**: Sort `MediaStreams.filter(Type == "Audio")` in stream order; the 1-based position (1, 2, ...) of the chosen `audioStreamIndex` is `--aid=<pos>`. If `audioStreamIndex == null` ("关闭"), pass `--aid=no`.
  - **Subtitle**: Embedded subtitle streams get `sid = 1..K` in order of `MediaStreams.filter(Type == "Subtitle" && !IsExternal)`. External subtitles passed via `--sub-files` are appended immediately after embedded subtitles as `sid = K+1 .. K+M` in the exact order passed! Alternatively, once `track-list` arrives over IPC on `file-loaded`, verify `ff-index == emby_stream_index` (for embedded tracks) or external filename match for 100% precision.

---

### A.5 Exact Emby Playback Progress Reporting State Machine

#### 1. Ticks Conversion Formula
Emby measures all positions and durations in **100-nanosecond ticks**:
$$\text{PositionTicks} = \text{round}(\text{seconds} \times 10,000,000)$$
$$\text{seconds} = \frac{\text{PositionTicks}}{10,000,000.0}$$

```rust
pub const EMBY_TICKS_PER_SECOND: f64 = 10_000_000.0;

#[inline]
pub fn seconds_to_ticks(secs: f64) -> i64 {
    if !secs.is_finite() || secs < 0.0 { 0 } else { (secs * EMBY_TICKS_PER_SECOND).round() as i64 }
}

#[inline]
pub fn ticks_to_seconds(ticks: i64) -> f64 {
    if ticks <= 0 { 0.0 } else { (ticks as f64) / EMBY_TICKS_PER_SECOND }
}
```

#### 2. Three-Stage Session Reporting Lifecycle (Owned by Rust Background Task)
Run the Emby progress reporter inside the Rust `mpv` session supervisor task so it works identically in **both** `embedded_osd` and `external_mpv` modes even if the frontend React page isn't actively polling:

1. **Stage 1 — Start (`POST /Sessions/Playing`)**:
   - Triggered once when `mpv` emits `{"event": "file-loaded"}` over IPC.
   - Body:
     ```json
     {
       "ItemId": "<item_id>",
       "MediaSourceId": "<media_source_id>",
       "PlaySessionId": "<play_session_id>",
       "PlayMethod": "DirectPlay",
       "PositionTicks": 160000000,
       "CanSeek": true,
       "IsPaused": false,
       "IsMuted": false,
       "VolumeLevel": 100,
       "AudioStreamIndex": 1,
       "SubtitleStreamIndex": 3
     }
     ```
2. **Stage 2 — Heartbeat & State Transitions (`POST /Sessions/Playing/Progress`)**:
   - **Periodic Heartbeat**: Every **10 seconds** via `tokio::time::interval(Duration::from_secs(10))` while session is active and `last_position_ticks > 0` (`EventName: "TimeUpdate"`).
   - **Immediate Event Triggers** (debounced `250ms` to coalesce rapid slider drags):
     - Pause toggled -> `EventName: "Pause"` or `"Unpause"`
     - Seek completed (`{"event": "seek"}` / `{"event": "playback-restart"}`) -> `EventName: "TimeUpdate"`
     - Audio/Subtitle track changed -> `EventName: "AudioTrackChange"` / `"SubtitleTrackChange"`
     - Volume/Mute changed -> `EventName: "VolumeChange"`
   - Body: Same fields as `/Sessions/Playing` plus `"EventName": "<EmbyProgressEventName>"` and `"PlaybackRate": speed`.
3. **Stage 3 — Stop / Quit / EOF (`POST /Sessions/Playing/Stopped`)**:
   - **CRITICAL ANTI-ZERO-RESET RULE**: Maintain `last_valid_position_ticks: i64` in Rust session memory updated on every valid `time-pos` observation (`time_pos > 0.0`). When `mpv` hits EOF (`eof-reached == true` or `end-file` with `reason == "eof"`), set reported ticks to `duration_ticks` (or `last_valid_position_ticks` if duration unknown). When the user closes `mpv` (`q` / window close / `mpv_stop`), `mpv`'s IPC pipe closes immediately — use the cached `last_valid_position_ticks` (NEVER query `time-pos` after quit or send `0`!).
   - Body:
     ```json
     {
       "ItemId": "<item_id>",
       "MediaSourceId": "<media_source_id>",
       "PlaySessionId": "<play_session_id>",
       "PositionTicks": 8350000000
     }
     ```
   - If `DeliveryMethod == "Transcode"`, also send `DELETE /Videos/ActiveEncodings?DeviceId={DeviceId}&PlaySessionId={PlaySessionId}` right after `/Sessions/Playing/Stopped` so Emby frees ffmpeg transcode workers immediately.
   - **Watched Threshold (`watchedThresholdPercent`, default `80%`)**: If `last_valid_position_ticks as f64 / duration_ticks as f64 >= (threshold / 100.0)` and `reason == "eof"`, set `completedWatchedThreshold = true` in `MpvEndedPayload`. Emby automatically marks items played around 90%, and if `completedWatchedThreshold && position_pct < 0.90`, Rust can optionally invoke `POST /Users/{UserId}/PlayedItems/{ItemId}` so the `80%` setting in `01_功能设计说明.md` (§F-11 / §6 P-2) is honored accurately.

---

## Part B — Dual-Mode mpv Engine on Windows Tauri v2

### B.1 Why We Use Process Isolation + Named Pipe IPC (No C `libmpv` DLL Linking)
1. **Zero C ABI / DLL Hell**: Linking `libmpv-2.dll` into Rust on Windows requires matching MSVC/MinGW import libraries, crashes the entire Tauri process if a GPU driver or Lua script faults, and breaks user-installed standalone `mpv` builds (shinchiro / zhongfly / scoop).
2. **100% `portable_config` Compatibility**: Spawning `mpv.exe --config-dir=<abs_path_to_portable_config>` executes the complete native `mpv` runtime — LuaJIT (`scripts/*.lua`), MuJS (`scripts/*.js`), `script-opts/*.conf`, `stats.lua`, and `gpu-next` GLSL shaders (`shaders/*.glsl` via `~~/shaders/...`) all work identically in both modes.

---

### B.2 Win32 Architecture for `embedded_osd` Mode (Solving the WebView2 + `d3d11` Airspace Problem)

#### 1. Architectural Comparison & Pitfalls on Windows 10/11

| Approach | How It Works | Windows DWM / WebView2 Reality | Verdict |
|---|---|---|---|
| **Anti-Pattern 1: Single HWND `--wid=<tauri_hwnd>`** | Pass Tauri window's top-level HWND directly to `mpv.exe --wid` while WebView2 has `transparent: true`. | Tauri's top-level HWND contains child `Chrome_WidgetWin_0` / `Chrome_WidgetWin_1` HWNDs covering 100% of client area. `mpv` (`vo=gpu-next`, `d3d11`) creates a DXGI SwapChain on the parent HWND *behind* child HWNDs. Win32 child windows violate DWM alpha compositing over parent SwapChains -> black/occluded video, severe resize flicker, and mouse events swallowed by WebView2 or stolen by `mpv`. | **REJECTED (Broken on Windows)** |
| **Anti-Pattern 2: Sibling Child HWND `--wid` inside same Tauri window** | Create a child `STATIC` HWND for `mpv` next to WebView2's child HWND. | Classic Win32 **Child Window Airspace limitation**: sibling `WS_CHILD` HWNDs clip each other opaque; WebView2 **cannot** alpha-blend semi-transparent OSD bars, gradients, or blur menus (`55-62`) on top of a sibling child HWND. | **REJECTED (No Alpha OSD)** |
| **Recommended Blueprint: Win32 Owned Overlay Pair (Borderless `mpv` Video HWND + Owned Transparent Tauri `player-osd` WebView2 Window)** | `mpv.exe` renders pure hardware `gpu-next` (`d3d11`) in its own borderless top-level window (`mpv_hwnd`, retrieved via IPC `window-id`), while a frameless `transparent: true` Tauri v2 window (`player-osd`, `osd_hwnd`) sets `GWLP_HWNDPARENT = mpv_hwnd` (Win32 **Owner**, *not* `WS_CHILD` parent!) and locks exact physical screen bounds via `SetWindowPos`. | **100% DWM DirectComposition Per-Pixel Alpha**: Top-level owned popup windows are composited by Windows DWM on GPU with full alpha transparency, `backdrop-filter`, smooth 60/120fps animations, zero SwapChain contention, zero extra WebView2 memory overhead, automatic Z-order locking (OSD stays strictly above video without covering Alt-Tabbed apps!), and 100% mouse/keyboard focus in React OSD! | **SELECTED (Battle-Tested)** |

#### 2. Step-by-Step Win32 Lifecycle Blueprint for `rust-mpv` (`embedded_osd` Mode)

1. **Step 1 — Open or Reuse Tauri `player-osd` Window Immediately (`t = 0ms`)**:
   - Create `WebviewWindow` with label `"player-osd"` pointing to `index.html?window=player-osd` (or hash `#/player-osd`):
     ```rust
     let osd_win = tauri::WebviewWindowBuilder::new(
         app_handle,
         "player-osd",
         tauri::WebviewUrl::App("index.html?window=player-osd".into()),
     )
     .title(&request.title)
     .inner_size(1280.0, 720.0)
     .min_inner_size(960.0, 540.0)
     .center()
     .decorations(false)
     .transparent(true)
     .shadow(false)
     .skip_taskbar(true) // Taskbar entry belongs to the owned video host or main app
     .visible(true)
     .build()?;
     ```
   - If `settings.player.alwaysFullscreen` is `true` (or default fullscreen per `01_功能设计说明.md`), call `osd_win.set_fullscreen(true)?`.
   - If `settings.player.hideMainOnPlay` is `true`, call `main_win.hide()?`.
   - **Frontend CSS Requirement for `?window=player-osd`**:
     - While `buffering && positionSeconds == 0` (before `file-loaded`), React renders a solid `#000000` backdrop with movie Logo + spinner so the desktop never flashes through.
     - Once `mpv://session-started` / first `mpv://state-changed` arrives, `html, body, #root` and the root player container use `background: transparent !important;` so `mpv`'s `d3d11` video frame shines straight through!

2. **Step 2 — Spawn Borderless `mpv.exe` Positioned Off-Flash & Connect Named Pipe (`t = 5..120ms`)**:
   - Extract `osd_hwnd: isize` from `osd_win` via `raw_window_handle::HasWindowHandle`:
     ```rust
     use raw_window_handle::{HasWindowHandle, RawWindowHandle};

     pub fn extract_hwnd(win: &tauri::WebviewWindow) -> anyhow::Result<isize> {
         let handle = win.window_handle()?.as_raw();
         match handle {
             RawWindowHandle::Win32(h) => Ok(h.hwnd.get()),
             _ => anyhow::bail!("Unsupported non-Win32 window handle"),
         }
     }
     ```
   - Read exact **physical** screen rectangle of `osd_hwnd` using `GetWindowRect` (`RECT { left, top, right, bottom }` — always use physical Win32 pixels so 125% / 150% Windows DPI scaling never causes offset!).
   - Pass `--geometry={width}x{height}+{left}+{top}` and `--no-border` to `mpv.exe` so `mpv` opens at the exact physical rectangle from frame 1.

3. **Step 3 — Bind Win32 Owner Relationship (`GWLP_HWNDPARENT`) Once IPC Reports `window-id`**:
   - Right after Named Pipe IPC connects, query `{"command": ["get_property", "window-id"], "request_id": 1}` (retry up to 20x50ms until `data` is a positive integer `mpv_hwnd: isize`).
   - Establish the Win32 **Owner** link (`osd_hwnd` owned by `mpv_hwnd`) and snap rects:
     ```rust
     #[cfg(windows)]
     pub fn bind_osd_to_mpv_hwnd(osd_hwnd: isize, mpv_hwnd: isize) {
         use windows_sys::Win32::Foundation::RECT;
         use windows_sys::Win32::UI::WindowsAndMessaging::{
             GetWindowRect, SetWindowLongPtrW, SetWindowPos,
             GWLP_HWNDPARENT, HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
         };

         unsafe {
             // 1. Align mpv_hwnd physical bounds to current osd_hwnd bounds
             let mut rect = RECT { left: 0, top: 0, right: 1280, bottom: 720 };
             if GetWindowRect(osd_hwnd as _, &mut rect) != 0 {
                 let w = (rect.right - rect.left).max(1);
                 let h = (rect.bottom - rect.top).max(1);
                 SetWindowPos(
                     mpv_hwnd as _,
                     std::ptr::null_mut(),
                     rect.left,
                     rect.top,
                     w,
                     h,
                     SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW,
                 );
             }

             // 2. Make mpv_hwnd the Win32 OWNER of osd_hwnd (NOT WS_CHILD!).
             // Windows DWM now guarantees osd_hwnd is ALWAYS directly above mpv_hwnd
             // in Z-order with full DirectComposition per-pixel alpha transparency!
             SetWindowLongPtrW(osd_hwnd as _, GWLP_HWNDPARENT, mpv_hwnd);

             // 3. Ensure osd_hwnd sits at top of its owner chain and retains input focus
             SetWindowPos(
                 osd_hwnd as _,
                 HWND_TOP,
                 rect.left,
                 rect.top,
                 (rect.right - rect.left).max(1),
                 (rect.bottom - rect.top).max(1),
                 SWP_SHOWWINDOW,
             );
         }
     }
     ```

4. **Step 4 — Real-Time Geometry & Fullscreen Synchronization**:
   - Attach `osd_win.on_window_event(...)` listener in Rust:
     - On `tauri::WindowEvent::Moved(_)` or `tauri::WindowEvent::Resized(_)`: call `sync_mpv_rect_to_osd(osd_hwnd, mpv_hwnd)` (`GetWindowRect(osd_hwnd)` -> `SetWindowPos(mpv_hwnd, null, left, top, w, h, SWP_NOACTIVATE | SWP_NOZORDER)`). Because both are in Win32 physical screen pixels, multi-monitor mixed-DPI transitions (100% <-> 125% <-> 150%) stay 1:1 pixel-accurate!
     - On `mpv_toggle_fullscreen`: toggle `osd_win.set_fullscreen(!is_fs)?` — the resulting `Resized`/`Moved` event automatically stretches `mpv_hwnd` to the exact monitor fullscreen rectangle `rcMonitor` (`2560x1440` etc.) without needing mpv's own `--fs` state machine to fight DWM!
     - On `tauri::WindowEvent::Destroyed` / `CloseRequested`: trigger `mpv_stop()` (which sends `quit` over IPC, reports `/Sessions/Playing/Stopped` to Emby, kills child `mpv.exe` if still alive after 500ms, and restores `main` window if `hideMainOnPlay` hid it).

---

### B.3 Exact `mpv.exe` CLI Flags for Both Modes

Always spawn `mpv.exe` using `tokio::process::Command` (or `std::process::Command`) with Windows creation flag **`CREATE_NO_WINDOW` (`0x08000000`)** so Windows never flashes a black console box.

#### Common Base Arguments (Both Modes)
```text
--config=yes
--config-dir=<abs_path_to_portable_config>
--input-ipc-server=\\.\pipe\emby_mpv_<session_uuid>
--force-media-title=<display_title>
--hwdec=<settings.player.hwdec>                     # e.g. auto-safe
--vo=<settings.player.videoOutput>                  # e.g. gpu-next
--demuxer-max-bytes=<maxCacheMb>MiB                 # e.g. 300MiB
--cache-secs=<maxCacheSeconds>                      # e.g. 300
--tls-verify=<"no" if ignoreSsl else "yes">
--http-header-fields=X-Emby-Token: <access_token>,X-Emby-Authorization: <auth_value>
--start=<start_seconds_f64>                         # omitted if <= 0.5s
--aid=<mapped_mpv_aid_or_no>                        # if explicitly chosen
--sid=<mapped_mpv_sid_or_no>                        # if explicitly chosen
```

- **External Subtitles (`externalSubtitles`)**:
  - On Windows, URLs contain `:` (`http://...`), and `;` is mpv's path-list separator on Windows! Instead of fragile CLI escaping for multiple HTTP URLs in `--sub-files`, pass `--sub-file=<url>` once per external subtitle track (mpv supports repeating `--sub-file=<url>` on the command line without separator ambiguity!) OR load them via JSON IPC `["sub-add", "<url>", "auto", "<title>", "<lang>"]` right on `file-loaded`! Passing repeated `--sub-file=<url>` (or IPC `sub-add` which also preserves track `title` and `lang` in `track-list`!) is 100% immune to `;` / `:` parsing bugs. **Recommendation**: Use IPC `["sub-add", url, select_flag, title, lang]` upon `start-file` / `file-loaded` so `track-list` displays the exact human-readable subtitle title & language!
- **Network Proxy**:
  - In `embedded_osd` mode: if `proxyMode == "manual"`, pass `--http-proxy=<proxyAddress>`; if `"direct"`, pass `--http-proxy=""`.
  - In `external_mpv` mode: if `!settings.player.externalUseSystemProxy`, pass `--no-config` override `--http-proxy=""` and clear `HTTP_PROXY`/`HTTPS_PROXY` env vars for child process.

#### Mode-Specific Arguments

| Mode | Additional CLI Arguments | Purpose |
|---|---|---|
| **Mode 1: `embedded_osd`** | `--no-border`<br>`--force-window=immediate`<br>`--keep-open=yes`<br>`--osc=no`<br>`--osd-bar=no`<br>`--osd-level=0` *(until stats toggled)*<br>`--input-default-bindings=no`<br>`--input-vo-keyboard=no`<br>`--cursor-autohide=no`<br>`--geometry=<W>x<H>+<X>+<Y>` | Disables mpv's built-in OSC/keybindings so our React OSD (`55-62`) owns all UI and shortcuts cleanly, while `portable_config` shaders, non-UI scripts, `mpv.conf` decoding settings, and subtitle renderer remain 100% active. |
| **Mode 2: `external_mpv`** | `--force-window=immediate`<br>`--keep-open=no`<br>`--autofit-larger=85%x85%` | Launches native standalone `mpv.exe` window with full native borders, user's `input.conf`, `osc` / `uosc` / `thumbfast` Lua scripts, while Rust stays connected via `\\.\pipe\emby_mpv_<session_uuid>` to sync `time-pos`, `pause`, track changes, and EOF back to Emby! |

#### Multi-Episode Playlist Preload in `external_mpv` Mode (`seriesLoadCount`, Default `5`)
When playing a Series episode in `external_mpv` mode (`52_settings_external_player.png` `剧集加载数量 = 5`):
1. Launch `mpv.exe` with the selected episode URL first.
2. In the background, resolve `PlaybackInfo` for up to `seriesLoadCount - 1` subsequent episodes in the season and append each via IPC:
   `{"command": ["loadfile", "<next_stream_url>", "append", "force-media-title=<S02E13 Title>"]}` (Note: in mpv v0.38+, `loadfile` 4th arg is an index/options map; safest cross-version syntax for mpv 0.35–0.40 is `{"command": ["loadfile", "<next_stream_url>", "append"]}`).
3. Store `Vec<PlaylistEntryMeta>` in Rust session state indexed by `playlist-pos` (`0..N`). Observe `playlist-pos`: whenever `playlist-pos` increments, report `/Sessions/Playing/Stopped` for the previous entry and `/Sessions/Playing` for the new `PlaylistEntryMeta`!

---

### B.4 Windows Named Pipe JSON IPC Protocol (`tokio::net::windows::named_pipe`)

#### 1. Connecting to `\\.\pipe\emby_mpv_<session_uuid>` with Backoff
`mpv.exe` creates the named pipe server asynchronously ~30–250ms after process spawn. Connect using `ClientOptions`:

```rust
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

pub async fn connect_mpv_pipe(pipe_name: &str, timeout_ms: u64) -> anyhow::Result<NamedPipeClient> {
    let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        match ClientOptions::new().open(pipe_name) {
            Ok(client) => return Ok(client),
            Err(e) => {
                // ERROR_FILE_NOT_FOUND (2) = mpv hasn't created pipe yet
                // ERROR_PIPE_BUSY (231) = pipe busy, retry briefly
                if tokio::time::Instant::now() >= deadline {
                    anyhow::bail!("Timed out connecting to mpv IPC pipe {}: {}", pipe_name, e);
                }
                tokio::time::sleep(Duration::from_millis(40)).await;
            }
        }
    }
}
```

Split the connected `NamedPipeClient` with `let (read_half, mut write_half) = tokio::io::split(client);`, wrap `read_half` in `BufReader::new(read_half).lines()`, and send commands via an `mpsc::UnboundedSender<String>` writer task (each JSON payload terminated by `\n`).

#### 2. `observe_property` Subscriptions Sent Immediately on Connect

| `observe_id` | mpv Property Name | JSON Type | Target Field / Purpose |
|---|---|---|---|
| `1` | `time-pos` | `f64 \| null` | `positionSeconds` & `last_valid_position_ticks` (**throttle UI `mpv://state-changed` emit to max 5 Hz / 200ms** to keep React buttery smooth!) |
| `2` | `duration` | `f64 \| null` | `durationSeconds` & `durationTicks` |
| `3` | `pause` | `bool` | `paused` + triggers immediate Emby `Pause`/`Unpause` progress report |
| `4` | `paused-for-cache` | `bool` | `buffering` spinner state |
| `5` | `demuxer-cache-duration` | `f64 \| null` | `bufferedSeconds` & `MpvStatsSnapshot.cacheDurationSeconds` |
| `6` | `demuxer-cache-state` | `object` | Extract `fw-bytes` / `total-bytes` for `MpvStatsSnapshot.totalCacheBytes` |
| `7` | `eof-reached` | `bool` | End-of-file detection (`keep-open=yes` sets `eof-reached=true` instead of quitting!) |
| `8` | `volume` | `f64` | `volume` (`0..150`) |
| `9` | `mute` | `bool` | `muted` |
| `10` | `speed` | `f64` | `speed` (`0.5x .. 2.5x`) |
| `11` | `aid` | `i64 \| bool \| string` | `aid` (`false` / `"no"` -> `null`, integer -> `Some(id)`) |
| `12` | `sid` | `i64 \| bool \| string` | `sid` (`false` / `"no"` -> `null`, integer -> `Some(id)`) |
| `13` | `secondary-sid` | `i64 \| bool \| string` | `secondarySid` |
| `14` | `track-list` | `array` | Maps to `MpvTrackItem[]` (`id`, `type`, `title`, `lang`, `codec`, `selected`, `default`, `external`, `ff-index`) -> emits `mpv://tracks-changed` |
| `15` | `chapter-list` | `array` | Maps to `MpvChapterItem[]` (`title`, `time`) for scrubber markers |
| `16` | `video-bitrate` | `f64 \| null` | `videoBitrate` (bps -> formatted e.g. `4.8 MB/s` or `5.1 Mbps` top-right in `55_player_fullscreen.png`) |
| `17` | `audio-bitrate` | `f64 \| null` | `audioBitrate` |
| `18` | `glsl-shaders` | `array<string>` | Active shader list -> reverse-maps to `Anime4kPreset` & `MpvStatsSnapshot.activeShaders` |
| `19` | `video-params` | `object` | `w`, `h`, `dw`, `dh`, `pixelformat`, `colormatrix`, `colorlevels`, `primaries`, `gamma` for `62_player_stats.png` |
| `20` | `hwdec-current` | `string` | e.g. `"d3d11va"` or `"no"` for `62_player_stats.png` |
| `21` | `frame-drop-count` | `i64` | Output `droppedFrames` (`decoder-frame-drop-count` for `decoderDroppedFrames`) |
| `22` | `playlist-pos` | `i64` | Tracks multi-episode advancement in `external_mpv` mode |

Wire format for subscribing on connect:
```json
{"command": ["observe_property", 1, "time-pos"], "request_id": 101}
{"command": ["observe_property", 2, "duration"], "request_id": 102}
```

#### 3. Exact IPC Command Payloads for Every Player Control (`55-62`)

1. **Play / Pause / Seek / Volume / Speed**:
   - Set pause: `{"command": ["set_property", "pause", true]}`
   - Toggle pause: `{"command": ["cycle", "pause"]}`
   - Relative seek (±10s / ±30s): `{"command": ["seek", 10.0, "relative"]}`
   - Scrubber absolute seek: `{"command": ["seek", 142.5, "absolute", "keyframes"]}` (or `"exact"` on mouse-up)
   - Volume & Mute: `{"command": ["set_property", "volume", 80.0]}` / `{"command": ["set_property", "mute", false]}`
   - Playback Speed (including long-press `2.5x` temporary speed): `{"command": ["set_property", "speed", 2.5]}`

2. **Audio, Primary Subtitle & Secondary Subtitle Switching (`TrackSelection`)**:
   - `{ kind: "off" }` -> `{"command": ["set_property", "sid", "no"]}` (or `"aid"` / `"secondary-sid"`)
   - `{ kind: "auto" }` -> `{"command": ["set_property", "sid", "auto"]}`
   - `{ kind: "id", id: 2 }` -> `{"command": ["set_property", "sid", 2]}`

3. **Video Zoom Submenu (`57_player_zoom_submenu.png`: 适应屏幕 / 拉伸 / 裁剪)**:
   | `VideoZoomMode` | UI Label | Exact mpv IPC Property Updates |
   |---|---|---|
   | `"fit"` | 适应屏幕 | `set_property("keepaspect", true)` + `set_property("panscan", 0.0)` + `set_property("video-aspect-override", "-1")` |
   | `"stretch"` | 拉伸 | `set_property("panscan", 0.0)` + `set_property("keepaspect", false)` |
   | `"crop"` | 裁剪 | `set_property("keepaspect", true)` + `set_property("panscan", 1.0)` |

4. **Anime4K Shader Submenu (`58_player_anime4k_submenu.png`: 关闭 + 6 HQ + 6 Fast)**:
   Use mpv's `~~/shaders/` prefix (which resolves directly to `<portable_config>/shaders/` on all platforms without Windows backslash escaping headaches!).
   - **`"off"` (关闭)**:
     `{"command": ["change-list", "glsl-shaders", "clr", ""]}`
   - **HQ Presets (6 modes)**:
     - `"hq_a"` (`Mode A (HQ)`): `["Clamp_Highlights", "Restore_CNN_VL", "Upscale_CNN_x2_VL", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_M"]`
     - `"hq_b"` (`Mode B (HQ)`): `["Clamp_Highlights", "Restore_CNN_Soft_VL", "Upscale_CNN_x2_VL", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_M"]`
     - `"hq_c"` (`Mode C (HQ)`): `["Clamp_Highlights", "Upscale_Denoise_CNN_x2_VL", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_M"]`
     - `"hq_aa"` (`Mode A+A (HQ)`): `["Clamp_Highlights", "Restore_CNN_VL", "Upscale_CNN_x2_VL", "Restore_CNN_M", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_M"]`
     - `"hq_bb"` (`Mode B+B (HQ)`): `["Clamp_Highlights", "Restore_CNN_Soft_VL", "Upscale_CNN_x2_VL", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Restore_CNN_Soft_M", "Upscale_CNN_x2_M"]`
     - `"hq_ca"` (`Mode C+A (HQ)`): `["Clamp_Highlights", "Upscale_Denoise_CNN_x2_VL", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Restore_CNN_M", "Upscale_CNN_x2_M"]`
   - **Fast Presets (6 modes)**:
     - `"fast_a"` (`Mode A (Fast)`): `["Clamp_Highlights", "Restore_CNN_M", "Upscale_CNN_x2_M", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_S"]`
     - `"fast_b"` (`Mode B (Fast)`): `["Clamp_Highlights", "Restore_CNN_Soft_M", "Upscale_CNN_x2_M", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_S"]`
     - `"fast_c"` (`Mode C (Fast)`): `["Clamp_Highlights", "Upscale_Denoise_CNN_x2_M", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_S"]`
     - `"fast_aa"` (`Mode A+A (Fast)`): `["Clamp_Highlights", "Restore_CNN_M", "Upscale_CNN_x2_M", "Restore_CNN_S", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Upscale_CNN_x2_S"]`
     - `"fast_bb"` (`Mode B+B (Fast)`): `["Clamp_Highlights", "Restore_CNN_Soft_M", "Upscale_CNN_x2_M", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Restore_CNN_Soft_S", "Upscale_CNN_x2_S"]`
     - `"fast_ca"` (`Mode C+A (Fast)`): `["Clamp_Highlights", "Upscale_Denoise_CNN_x2_M", "AutoDownscalePre_x2", "AutoDownscalePre_x4", "Restore_CNN_S", "Upscale_CNN_x2_S"]`
   - **IPC Application**: Map each short name `X` to `~~/shaders/Anime4K_{X}.glsl` and send:
     `{"command": ["set_property", "glsl-shaders", ["~~/shaders/Anime4K_Clamp_Highlights.glsl", ...]]}` (passing a JSON array to `set_property` `"glsl-shaders"` completely avoids `;` vs `:` OS path-list delimiter differences!).
   - **Missing Shader File Check**: Before sending, verify in Rust whether `<portable_config>/shaders/Anime4K_Clamp_Highlights.glsl` exists; if missing, emit a non-fatal warning / return descriptive message guiding user to copy `Anime4K_*.glsl` into `portable_config/shaders/` (or fallback to `~~/shaders/cas_light_sharpen.glsl` when testing).

5. **Runtime Subtitle Settings Modal (`59_player_subtitle_settings_1.png` & `60_player_subtitle_settings_2.png`)**:
   - `fontFamily` -> `set_property("sub-font", val)`
   - `delaySeconds` -> `set_property("sub-delay", val)`
   - `fontSize` -> `set_property("sub-font-size", val)` (default `55`)
   - `position` -> `set_property("sub-pos", val)` (`0..150`, default `100`)
   - `secondaryPosition` -> `set_property("secondary-sub-pos", val)` (`0..100`, default `0`)
   - `outlineSize` -> `set_property("sub-border-size", val)` (default `3.0`)
   - `scale` -> `set_property("sub-scale", val)` (default `1.0`)
   - `assOverrideStrip` -> `set_property("sub-ass-override", if strip { "strip" } else { "yes" })`

6. **Playback Statistics Overlay (`62_player_stats.png`)**:
   - **React Stats Panel (`mpv_get_stats` / `mpv://stats-updated`)**: Query one-shot properties (`file-size`, `file-format`, `current-vo`, `gpu-api`, `avsync`, `display-fps`, `video-codec`, `container-fps`, `audio-codec-name`, `current-ao`, `audio-device`, `audio-params`) every `1000ms` while the stats overlay is open on the React side, populating `MpvStatsSnapshot` so `PlayerOsdView.tsx` renders crisp monospace stats matching `62_player_stats.png`.
   - **Optional Native `stats.lua` Toggle**: Sending `{"command": ["set_property", "osd-level", 1]}` + `{"command": ["script-binding", "stats/display-stats-toggle"]}` also toggles mpv's built-in `stats.lua` directly on the D3D11 video surface. Prefer the React `MpvStatsSnapshot` overlay in `embedded_osd` mode so typography and layout remain 100% consistent with our OSD theme, while `i` key in `external_mpv` mode triggers `stats/display-stats-toggle` via `portable_config/input.conf`.

---

## C. Portable Config Path Resolution (`portableConfigDir`)

`config_get_paths` and `mpv_play` must resolve `portable_config` deterministically:
1. Check `<workspace_or_cwd>/portable_config` (used during `tauri dev` — already populated in repo root!).
2. Check `<exe_dir>/portable_config` (for portable zip builds).
3. Fallback to `<app_data_dir>/portable_config`: if missing, copy default `mpv.conf`, `input.conf`, `README.md`, `script-opts/stats.conf`, `scripts/emby_client_hook.lua`, and `shaders/cas_light_sharpen.glsl` into `<app_data_dir>/portable_config` so **Settings → 打开插件配置目录** (`config_open_portable_config` via `tauri_plugin_opener::open_path`) always opens a valid, populated folder in Windows Explorer.
