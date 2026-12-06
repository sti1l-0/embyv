/**
 * Shared Danmaku (弹幕) contracts (`src/types/danmaku.ts`)
 * Mirrors Rust DTOs in `src-tauri/src/danmaku/models.rs` (`#[serde(rename_all = "camelCase")]`).
 */

export type DanmakuMode = "scroll" | "top" | "bottom";

export type DanmakuProviderKind =
  | "bilibili_pgc"
  | "bilibili_ugc"
  | "dandanplay"
  | "local_xml";

export interface DanmakuComment {
  timeSeconds: number;
  mode: DanmakuMode;
  /** Standard `#RRGGBB` hex color (e.g. `"#FFFFFF"`) */
  colorHex: string;
  text: string;
  fontSize?: number;
}

export interface DanmakuMatchCandidate {
  /** Namespaced episode ID (`>= 1_000_000_000_000` = Bilibili `cid`, `< 1_000_000_000_000` = DandanPlay `episodeId`) */
  episodeId: number;
  animeId?: number;
  animeTitle: string;
  episodeTitle: string;
  provider: string;
  confidence?: number;
}

export interface DanmakuAutoMatchRequest {
  fileName: string;
  fileSizeBytes?: number;
  durationSeconds?: number;
  seriesName?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  title?: string;
  generateAssForMpv?: boolean;
  videoWidth?: number;
  videoHeight?: number;
}

export type DanmakuSourceKind =
  | "bilibili"
  | "dandanplay"
  | "local_xml"
  | "none";

export interface DanmakuLoadResult {
  matched: boolean;
  source: DanmakuSourceKind;
  episodeId: number | null;
  animeTitle: string | null;
  episodeTitle: string | null;
  comments: DanmakuComment[];
  assFilePath?: string | null;
  candidates: DanmakuMatchCandidate[];
  /** Actionable Chinese diagnostic / status text for OSD toast & Danmaku modal */
  statusMessage?: string | null;
}

export interface DanmakuRenderAssRequest {
  comments: DanmakuComment[];
  videoWidth?: number;
  videoHeight?: number;
  outputTag?: string;
}

/** Persistent Danmaku settings (`53_settings_danmaku.png`, `61_player_danmaku_settings.png`) */
export interface DanmakuSettings {
  enabled: boolean;
  fontFamily: string;
  fontSize: number;
  delaySeconds: number;
  rowsScroll: number;
  rowsTop: number;
  rowsBottom: number;
  scale: number;
  gap: number;
  /** Percentage 10..100 */
  opacity: number;
  /** Speed multiplier 0.5..2.0 */
  speed: number;
  followPlaybackSpeed: boolean;
  apiBaseUrl: string;
  /** Optional official DandanPlay Open API AppId (`X-AppId`) */
  dandanAppId: string;
  /** Optional official DandanPlay Open API AppSecret (used to sign `X-Signature`) */
  dandanAppSecret: string;
}

export const DEFAULT_DANMAKU_SETTINGS: DanmakuSettings = {
  enabled: true,
  fontFamily: "Microsoft YaHei UI",
  fontSize: 28,
  delaySeconds: 0,
  rowsScroll: 5,
  rowsTop: 3,
  rowsBottom: 3,
  scale: 1.0,
  gap: 4,
  opacity: 100,
  speed: 1.0,
  followPlaybackSpeed: false,
  apiBaseUrl: "https://api.dandanplay.net",
  dandanAppId: "",
  dandanAppSecret: "",
};
