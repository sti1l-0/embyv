/**
 * Shared application settings & environment path contracts (`src/types/settings.ts`)
 * Mirrors Rust DTOs in `src-tauri/src/config/models.rs` (`#[serde(rename_all = "camelCase")]`).
 */

import { DEFAULT_DANMAKU_SETTINGS, type DanmakuSettings } from "./danmaku";
import type { Anime4kPreset, PlayerMode, VideoZoomMode } from "./player";

export type AppLanguage = "auto" | "zh-CN" | "zh-TW" | "en-US";
export type AppThemeMode = "dark" | "light" | "system";
export type LaunchPageMode = "home" | "last";
export type DetailTitleStyle = "logoOnly" | "logoAndText" | "textOnly";
export type EpisodeBackdropStyle = "seriesFirst" | "episodeFirst";
export type ChapterDisplayMode = "always" | "hover" | "hidden";
export type HomeHeroSource = "mixed" | "latest" | "topRated" | "random" | "favorites" | "off";
export type NetworkProxyMode = "system" | "direct" | "manual";
export type HwdecMode = "auto-safe" | "auto" | "d3d11va" | "nvdec" | "no";
export type VideoOutputDriver = "gpu-next" | "gpu" | "direct3d";
export type SkipSegmentMode = "prompt" | "auto" | "off";

/** Per-item remembered MediaSource / audio / subtitle choice (`01_功能设计说明.md` F-05) */
export interface SavedItemTrackPreference {
  mediaSourceId?: string;
  audioStreamIndex?: number | null;
  subtitleStreamIndex?: number | null;
}

export interface GeneralSettings {
  language: AppLanguage;
  themeMode: AppThemeMode;
  launchPage: LaunchPageMode;
  minimizeToTray: boolean;
}

export interface LibrarySettings {
  homeHeroSource: HomeHeroSource;
  hideLibrarySection: boolean;
  hideContinueWatching: boolean;
  detailTitleStyle: DetailTitleStyle;
  episodeBackdrop: EpisodeBackdropStyle;
  showChapters: ChapterDisplayMode;
  itemPreferences: Record<string, SavedItemTrackPreference>;
}

export interface NetworkSettings {
  /** Default `true` to allow self-signed HTTPS certificates on home NAS Emby servers */
  ignoreSsl: boolean;
  proxyMode: NetworkProxyMode;
  proxyAddress: string;
}

export interface PlayerSettings {
  /** Built-in Custom React OSD (`embedded_osd`) */
  playerMode: PlayerMode;
  /** Custom `mpv.exe` path; empty string uses automatic `./mpv/mpv.exe` / PATH / Scoop / Winget / Program Files discovery */
  mpvPath: string;
  seriesLoadCount: number;
  hwdec: HwdecMode;
  videoOutput: VideoOutputDriver;
  d3d11Gpu: string;
  alwaysFullscreen: boolean;
  hideMainOnPlay: boolean;
  seekForwardSeconds: number;
  seekBackwardSeconds: number;
  longPressSpeed: number;
  watchedThresholdPercent: number;
  /** Maximum software volume ceiling in percent (100..200, default 150, maps to mpv `--volume-max`) */
  volumeMax: number;
  preferredAudioLang: string;
  preferredSubLang: string;
  secondarySubEnabled: boolean;
  preferredSecondarySubLang: string;
  preloadNextEpisode: boolean;
  maxCacheMb: number;
  maxCacheSeconds: number;
  defaultShaderPreset: Anime4kPreset;
  defaultZoomMode: VideoZoomMode;
  /** Skip intro/recap behavior: `"prompt"` (show floating button), `"auto"` (auto-skip), `"off"` */
  skipIntroMode: SkipSegmentMode;
  /** Skip outro/credits behavior: `"prompt"`, `"auto"`, `"off"` */
  skipOutroMode: SkipSegmentMode;
  /** Query public crowdsourced databases (IntroDB / AniSkip) when server/chapter markers are absent */
  skipUseOnlineDb: boolean;
}

export interface SubtitleSettings {
  fontFamily: string;
  fontSize: number;
  position: number;
  secondaryPosition: number;
  outlineSize: number;
  shadowOffset: number;
  scale: number;
  bold: boolean;
  primaryColor: string;
  outlineColor: string;
  shadowColor: string;
}

/** Custom keyboard shortcut bindings & global Win32 Boss Key (`老板键`) */
export interface ShortcutSettings {
  playPause: string;
  seekBackward: string;
  seekForward: string;
  speedBoost: string;
  volumeUp: string;
  volumeDown: string;
  toggleFullscreen: string;
  toggleMute: string;
  toggleDanmaku: string;
  toggleStats: string;
  /** Global Win32 hotkey combo (e.g. `"Ctrl+Alt+H"` or `"Alt+Q"`) */
  bossKey: string;
  bossKeyEnabled: boolean;
}

export interface AppSettings {
  general: GeneralSettings;
  library: LibrarySettings;
  network: NetworkSettings;
  player: PlayerSettings;
  subtitle: SubtitleSettings;
  danmaku: DanmakuSettings;
  shortcuts: ShortcutSettings;
}

export interface MpvDetectionResult {
  found: boolean;
  resolvedPath: string | null;
  version: string | null;
  candidates: string[];
}

export interface AppPathsInfo {
  appDataDir: string;
  portableConfigDir: string;
  logsDir: string;
  cacheDir: string;
  settingsFile: string;
  serversFile: string;
}

export type MpvDownloadStage =
  | "fetching_release"
  | "downloading"
  | "extracting"
  | "done"
  | "error";

export interface MpvDownloadProgressPayload {
  stage: MpvDownloadStage;
  downloadedBytes: number;
  totalBytes?: number | null;
  percent?: number | null;
  message: string;
  resolvedPath?: string | null;
}

export interface PortableStatus {
  isPortableMode: boolean;
  canWriteExeDir: boolean;
  appExeDir: string;
  dataRootDir: string;
  markerFilePath: string;
}

export const CONFIG_EVENTS = {
  MPV_DOWNLOAD_PROGRESS: "config://mpv-download-progress",
  SETTINGS_UPDATED: "config://settings-updated",
} as const;

export const SYSTEM_EVENTS = {
  BOSS_KEY_TRIGGERED: "system://boss-key-triggered",
  TRAY_RESTORE: "system://tray-restore",
} as const;

export const DEFAULT_SHORTCUT_SETTINGS: ShortcutSettings = {
  playPause: "Space",
  seekBackward: "ArrowLeft",
  seekForward: "ArrowRight",
  speedBoost: "ArrowRight",
  volumeUp: "ArrowUp",
  volumeDown: "ArrowDown",
  toggleFullscreen: "KeyF",
  toggleMute: "KeyM",
  toggleDanmaku: "KeyD",
  toggleStats: "KeyI",
  bossKey: "Ctrl+Alt+H",
  bossKeyEnabled: false,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  general: {
    language: "auto",
    themeMode: "dark",
    launchPage: "home",
    minimizeToTray: false,
  },
  library: {
    homeHeroSource: "mixed",
    hideLibrarySection: false,
    hideContinueWatching: false,
    detailTitleStyle: "logoOnly",
    episodeBackdrop: "seriesFirst",
    showChapters: "always",
    itemPreferences: {},
  },
  network: {
    ignoreSsl: true,
    proxyMode: "system",
    proxyAddress: "DIRECT",
  },
  player: {
    playerMode: "embedded_osd",
    mpvPath: "",
    seriesLoadCount: 5,
    hwdec: "auto-safe",
    videoOutput: "gpu-next",
    d3d11Gpu: "auto",
    alwaysFullscreen: false,
    hideMainOnPlay: false,
    seekForwardSeconds: 10,
    seekBackwardSeconds: 10,
    longPressSpeed: 2.5,
    watchedThresholdPercent: 80,
    volumeMax: 150,
    preferredAudioLang: "default",
    preferredSubLang: "default",
    secondarySubEnabled: false,
    preferredSecondarySubLang: "off",
    preloadNextEpisode: true,
    maxCacheMb: 300,
    maxCacheSeconds: 300,
    defaultShaderPreset: "off",
    defaultZoomMode: "fit",
    skipIntroMode: "prompt",
    skipOutroMode: "prompt",
    skipUseOnlineDb: true,
  },
  subtitle: {
    fontFamily: "Microsoft YaHei UI",
    fontSize: 55,
    position: 100,
    secondaryPosition: 0,
    outlineSize: 3,
    shadowOffset: 0,
    scale: 1.0,
    bold: false,
    primaryColor: "#FFFFFFFF",
    outlineColor: "#FF000000",
    shadowColor: "#00000000",
  },
  danmaku: DEFAULT_DANMAKU_SETTINGS,
  shortcuts: DEFAULT_SHORTCUT_SETTINGS,
};
