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

export type DanmakuOutlineStyle = "stroke" | "heavy" | "shadow" | "none";

/** Persistent Danmaku settings (`53_settings_danmaku.png`, `61_player_danmaku_settings.png`) */
export interface DanmakuSettings {
  enabled: boolean;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  outlineStyle: DanmakuOutlineStyle;
  delaySeconds: number;
  rowsScroll: number;
  rowsTop: number;
  rowsBottom: number;
  /** Vertical screen coverage ratio: 0.25 | 0.5 | 0.75 | 1.0 */
  displayArea: number;
  /** Reserve bottom subtitle safe area for scrolling & bottom danmaku */
  preventSubtitleOverlap: boolean;
  /** Maximum active danmaku on screen simultaneously (0 = unlimited) */
  maxOnScreen: number;
  /** Merge identical danmaku within a short time window into `text ×N` */
  mergeDuplicates: boolean;
  /** Type-based blocking flags */
  blockScroll: boolean;
  blockTop: boolean;
  blockBottom: boolean;
  /** Block non-white colored danmaku */
  blockColor: boolean;
  /** Keyword / `/regex/` block rules */
  blockedKeywords: string[];
  scale: number;
  gap: number;
  /** Percentage 10..100 */
  opacity: number;
  /** Speed multiplier 0.5..2.5 */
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
  fontWeight: 600,
  outlineStyle: "stroke",
  delaySeconds: 0,
  rowsScroll: 5,
  rowsTop: 3,
  rowsBottom: 3,
  displayArea: 1.0,
  preventSubtitleOverlap: true,
  maxOnScreen: 0,
  mergeDuplicates: false,
  blockScroll: false,
  blockTop: false,
  blockBottom: false,
  blockColor: false,
  blockedKeywords: [],
  scale: 1.0,
  gap: 4,
  opacity: 100,
  speed: 1.0,
  followPlaybackSpeed: false,
  apiBaseUrl: "https://api.dandanplay.net",
  dandanAppId: "",
  dandanAppSecret: "",
};
