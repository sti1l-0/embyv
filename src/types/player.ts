/**
 * Shared mpv playback & OSD contracts (`src/types/player.ts`)
 * Mirrors Rust DTOs in `src-tauri/src/mpv/models.rs` (`#[serde(rename_all = "camelCase")]`).
 */

import type { ExternalSubtitleTrack } from "./emby";

/**
 * Built-in custom React OSD mode (`embedded_osd`, Win32 Owned Overlay Pair + `portable_config` shaders/scripts).
 */
export type PlayerMode = "embedded_osd";

/** Video zoom / aspect modes (`57_player_zoom_submenu.png`: 适应屏幕 / 拉伸 / 裁剪) */
export type VideoZoomMode = "fit" | "stretch" | "crop";

/** Video enhancement presets (`58_player_anime4k_submenu.png`: 关闭 + 6 HQ + 6 Fast) */
export type Anime4kPreset =
  | "off"
  | "hq_a"
  | "hq_b"
  | "hq_c"
  | "hq_aa"
  | "hq_bb"
  | "hq_ca"
  | "fast_a"
  | "fast_b"
  | "fast_c"
  | "fast_aa"
  | "fast_bb"
  | "fast_ca";

/** Track selector union (`off` = 关闭, `auto` = 默认, `id` = specific track id / stream index) */
export type TrackSelection =
  | { kind: "off" }
  | { kind: "auto" }
  | { kind: "id"; id: number };

/** Pre-mounted Series episode playlist entry (`seriesLoadCount`) */
export interface MpvPlaylistEntry {
  itemId: string;
  mediaSourceId?: string;
  title: string;
  subTitle?: string;
  year?: number;
  logoUrl?: string;
  startPositionTicks?: number;
  durationTicks?: number;
  audioStreamIndex?: number | null;
  subtitleStreamIndex?: number | null;
}

export interface MpvPlayRequest {
  itemId: string;
  mediaSourceId: string;
  playSessionId?: string;
  /** Optional pre-resolved stream URL; if omitted, Rust resolves via active Emby session */
  streamUrl?: string;
  title: string;
  /** Secondary watermark subtitle, e.g. `"S2E12 · 集名"` or `"2001"` */
  subTitle?: string;
  year?: number;
  logoUrl?: string;
  backdropUrl?: string;
  startPositionTicks?: number;
  durationTicks?: number;
  /** Emby stream index or `null` / `-1` for off (`关闭`) */
  audioStreamIndex?: number | null;
  /** Emby stream index or `null` / `-1` for off (`关闭`) */
  subtitleStreamIndex?: number | null;
  secondarySubtitleStreamIndex?: number | null;
  externalSubtitles?: ExternalSubtitleTrack[];
  requestHeaders?: Record<string, string>;
  playerModeOverride?: PlayerMode;
  seriesId?: string;
  seasonId?: string;
  nextEpisodeItemId?: string;
  /** Optional multi-episode playlist queue pre-mounted into mpv (`⏮` / `⏭` switching) */
  playlistQueue?: MpvPlaylistEntry[];
  initialPlaylistIndex?: number;
}

export interface MpvSessionInfo {
  sessionId: string;
  playerMode: PlayerMode;
  ipcPipeName: string;
  portableConfigDir: string;
  mpvExecutable: string;
  pid?: number;
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  title: string;
  subTitle?: string;
  year?: number;
  logoUrl?: string;
}

export interface MpvTrackItem {
  /** mpv internal track id (`aid` / `sid` / `vid`) */
  id: number;
  trackType: "video" | "audio" | "sub";
  title?: string;
  lang?: string;
  codec?: string;
  selected: boolean;
  isDefault: boolean;
  isExternal: boolean;
  /** Demuxer / FFmpeg stream index if reported by mpv */
  ffIndex?: number;
}

export interface MpvChapterItem {
  title: string;
  timeSeconds: number;
}

export interface MpvPlayerState {
  sessionId: string;
  playerMode: PlayerMode;
  itemId: string;
  title: string;
  subTitle?: string;
  year?: number;
  logoUrl?: string;
  paused: boolean;
  buffering: boolean;
  muted: boolean;
  fullscreen: boolean;
  /** 0 - 100 */
  volume: number;
  /** e.g. 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5 */
  speed: number;
  positionSeconds: number;
  durationSeconds: number;
  bufferedSeconds: number;
  /** Real-time video bitrate in bps (shown top-right in `55_player_fullscreen.png`) */
  videoBitrate: number;
  audioBitrate: number;
  aid: number | null;
  sid: number | null;
  secondarySid: number | null;
  zoomMode: VideoZoomMode;
  shaderPreset: Anime4kPreset;
  tracks: MpvTrackItem[];
  chapters: MpvChapterItem[];
  playlistPos?: number | null;
  playlistCount?: number | null;
}

/** Runtime subtitle tuning modal (`59_player_subtitle_settings_1.png`, `60_player_subtitle_settings_2.png`) */
export interface SubtitleRuntimeOverrides {
  fontFamily?: string;
  delaySeconds?: number;
  secondaryDelaySeconds?: number;
  fontSize?: number;
  position?: number;
  secondaryPosition?: number;
  outlineSize?: number;
  scale?: number;
  assOverrideStrip?: boolean;
}

/** Kernel playback statistics overlay (`62_player_stats.png`) */
export interface MpvStatsSnapshot {
  fileName: string;
  deviceId: string;
  mediaSourceId: string;
  playSessionId: string;
  fileSize?: number;
  containerFormat?: string;
  protocol?: string;
  totalCacheBytes: number;
  cacheDurationSeconds: number;
  videoOutputDriver: string;
  gpuApiContext: string;
  avSyncDiff: number;
  displayFps: number;
  droppedFrames: number;
  decoderDroppedFrames: number;
  outputWidth: number;
  outputHeight: number;
  pixelFormat: string;
  colorLevels: string;
  colormatrix: string;
  primaries: string;
  gammaTransfer: string;
  hwdecCurrent: string;
  videoCodec: string;
  videoFps: number;
  videoWidth: number;
  videoHeight: number;
  videoBitrate: number;
  audioCodec: string;
  audioOutputDriver: string;
  audioDevice: string;
  aoVolume: number;
  audioChannels: string;
  audioFormat: string;
  audioSampleRate: number;
  audioBitrate: number;
  activeShaders: string[];
}

export type MpvEndReason = "eof" | "stop" | "quit" | "error";

export interface MpvEndedPayload {
  sessionId: string;
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  reason: MpvEndReason;
  positionTicks: number;
  durationTicks: number;
  completedWatchedThreshold: boolean;
  nextEpisodeItemId?: string;
}

export interface MpvEpisodeChangedPayload {
  sessionId: string;
  playlistPos: number;
  playlistCount: number;
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  title: string;
  subTitle?: string;
  year?: number;
  logoUrl?: string;
  durationTicks?: number;
}

export interface MpvErrorPayload {
  sessionId?: string;
  code: string;
  message: string;
  rawOutput?: string;
}

/** Canonical Tauri event names emitted from `src-tauri/src/mpv/` */
export const MPV_EVENTS = {
  SESSION_STARTED: "mpv://session-started",
  STATE_CHANGED: "mpv://state-changed",
  TRACKS_CHANGED: "mpv://tracks-changed",
  STATS_UPDATED: "mpv://stats-updated",
  EPISODE_CHANGED: "mpv://episode-changed",
  EPISODE_ENDED: "mpv://episode-ended",
  ERROR: "mpv://error",
} as const;
