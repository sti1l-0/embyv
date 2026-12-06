import { openUrl } from "@tauri-apps/plugin-opener";
import { formatBitrate, formatChineseRuntime, ticksToSeconds } from "@/lib/format";
import type {
  AppIpcError,
  EmbyExternalUrl,
  EmbyItem,
  EmbyMediaSource,
  EmbyMediaStream,
  SavedItemTrackPreference,
} from "@/types";

const TRACK_PREFS_STORAGE_KEY = "emby_mpv_detail_track_prefs_v1";

/**
 * Sentinel value representing explicit "关闭" (track disabled -> `--aid=no` / `--sid=no`).
 * Notice Rust `src-tauri/src/mpv/mod.rs` treats `idx < 0` as `Some(None)` -> `--aid=no` / `--sid=no`,
 * while `null`/`undefined` falls back to default track selection.
 */
export const TRACK_OFF_INDEX = -1;

type StoredPrefsMap = Record<string, SavedItemTrackPreference>;

function readPrefsStore(): StoredPrefsMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(TRACK_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object") {
      return parsed as StoredPrefsMap;
    }
  } catch {
    // Ignore corrupted storage
  }
  return {};
}

function makePrefKey(serverId: string | undefined, itemId: string): string {
  return serverId ? `${serverId}:${itemId}` : itemId;
}

export function loadSavedTrackPreference(
  serverId: string | undefined,
  itemId: string,
  fallbackMap?: Record<string, SavedItemTrackPreference>,
): SavedItemTrackPreference | undefined {
  const store = readPrefsStore();
  const scopedKey = makePrefKey(serverId, itemId);
  return store[scopedKey] ?? store[itemId] ?? fallbackMap?.[scopedKey] ?? fallbackMap?.[itemId];
}

export function saveTrackPreference(
  serverId: string | undefined,
  itemId: string,
  pref: SavedItemTrackPreference,
): void {
  if (typeof window === "undefined" || !itemId) return;
  try {
    const store = readPrefsStore();
    const scopedKey = makePrefKey(serverId, itemId);
    store[scopedKey] = pref;
    // Keep at most 500 recent entries so localStorage stays compact
    const keys = Object.keys(store);
    if (keys.length > 500) {
      for (const oldKey of keys.slice(0, keys.length - 500)) {
        delete store[oldKey];
      }
    }
    window.localStorage.setItem(TRACK_PREFS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors
  }
}

export interface ResolvedTrackSelection {
  mediaSource: EmbyMediaSource | undefined;
  mediaSourceId: string;
  /** Emby stream index (`>= 0`) or `null` when "关闭" is selected */
  audioStreamIndex: number | null;
  /** Emby stream index (`>= 0`) or `null` when "关闭" is selected */
  subtitleStreamIndex: number | null;
  videoStreams: EmbyMediaStream[];
  audioStreams: EmbyMediaStream[];
  subtitleStreams: EmbyMediaStream[];
}

/**
 * Resolves valid `(mediaSourceId, audioStreamIndex, subtitleStreamIndex)` for an `EmbyItem`,
 * honoring persisted user preferences first and falling back to MediaSource / language defaults.
 */
export function resolveInitialTrackSelection(
  item: EmbyItem,
  saved?: SavedItemTrackPreference,
  preferredAudioLang?: string,
  preferredSubLang?: string,
): ResolvedTrackSelection {
  const sources = item.mediaSources ?? [];
  const mediaSource =
    (saved?.mediaSourceId
      ? sources.find((s) => s.id === saved.mediaSourceId)
      : undefined) ?? sources[0];

  const streams = mediaSource?.mediaStreams ?? [];
  const videoStreams = streams.filter((s) => s.type === "Video");
  const audioStreams = streams.filter((s) => s.type === "Audio");
  const subtitleStreams = streams.filter((s) => s.type === "Subtitle");

  // Resolve Audio stream
  let audioStreamIndex: number | null = null;
  if (audioStreams.length > 0) {
    if (saved && "audioStreamIndex" in saved) {
      if (saved.audioStreamIndex === null || saved.audioStreamIndex === TRACK_OFF_INDEX) {
        audioStreamIndex = null;
      } else if (
        typeof saved.audioStreamIndex === "number" &&
        audioStreams.some((s) => s.index === saved.audioStreamIndex)
      ) {
        audioStreamIndex = saved.audioStreamIndex;
      }
    }
    if (
      audioStreamIndex === null &&
      !(saved && (saved.audioStreamIndex === null || saved.audioStreamIndex === TRACK_OFF_INDEX))
    ) {
      const byPrefLang = matchStreamByPreferredLang(audioStreams, preferredAudioLang);
      const bySourceDefault =
        typeof mediaSource?.defaultAudioStreamIndex === "number"
          ? audioStreams.find((s) => s.index === mediaSource.defaultAudioStreamIndex)
          : undefined;
      const byFlagDefault = audioStreams.find((s) => s.isDefault);
      audioStreamIndex = (byPrefLang ?? bySourceDefault ?? byFlagDefault ?? audioStreams[0]).index;
    }
  }

  // Resolve Subtitle stream
  let subtitleStreamIndex: number | null = null;
  if (subtitleStreams.length > 0) {
    if (saved && "subtitleStreamIndex" in saved) {
      if (saved.subtitleStreamIndex === null || saved.subtitleStreamIndex === TRACK_OFF_INDEX) {
        subtitleStreamIndex = null;
      } else if (
        typeof saved.subtitleStreamIndex === "number" &&
        subtitleStreams.some((s) => s.index === saved.subtitleStreamIndex)
      ) {
        subtitleStreamIndex = saved.subtitleStreamIndex;
      }
    }
    if (
      subtitleStreamIndex === null &&
      !(
        saved &&
        (saved.subtitleStreamIndex === null || saved.subtitleStreamIndex === TRACK_OFF_INDEX)
      )
    ) {
      if (preferredSubLang && (preferredSubLang.toLowerCase() === "off" || preferredSubLang === "关闭")) {
        subtitleStreamIndex = null;
      } else {
        const byPrefLang = matchStreamByPreferredLang(subtitleStreams, preferredSubLang);
        const bySourceDefault =
          typeof mediaSource?.defaultSubtitleStreamIndex === "number"
            ? subtitleStreams.find((s) => s.index === mediaSource.defaultSubtitleStreamIndex)
            : undefined;
        const byFlagDefault = subtitleStreams.find((s) => s.isDefault);
        subtitleStreamIndex =
          (byPrefLang ?? bySourceDefault ?? byFlagDefault ?? subtitleStreams[0])?.index ?? null;
      }
    }
  }

  return {
    mediaSource,
    mediaSourceId: mediaSource?.id ?? item.id,
    audioStreamIndex,
    subtitleStreamIndex,
    videoStreams,
    audioStreams,
    subtitleStreams,
  };
}

function matchStreamByPreferredLang(
  streams: EmbyMediaStream[],
  pref?: string,
): EmbyMediaStream | undefined {
  if (!pref || pref === "default" || pref === "默认" || pref === "off" || pref === "关闭") {
    return undefined;
  }
  const needle = pref.toLowerCase();
  return streams.find(
    (s) =>
      s.language?.toLowerCase().includes(needle) ||
      s.displayLanguage?.toLowerCase().includes(needle) ||
      s.displayTitle?.toLowerCase().includes(needle),
  );
}

/**
 * Formats bytes matching both `3.8 GB` (`17_movie_detail_hero.png`) and `526.3 MB` (`26_series_detail_hero.png`).
 */
export function formatDetailBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function resolveVideoResolutionLabel(
  videoStream?: EmbyMediaStream,
  item?: EmbyItem,
): string {
  const width = videoStream?.width ?? item?.width ?? 0;
  const height = videoStream?.height ?? item?.height ?? 0;
  if (width >= 7600 || height >= 4300) return "8K";
  if (width >= 3800 || height >= 2100) return "4K";
  if (width >= 2500 || height >= 1400) return "1440p";
  if (width >= 1800 || height >= 1000) return "1080p";
  if (width >= 1200 || height >= 700) return "720p";
  if (height > 0) return `${height}p`;
  return "";
}

/**
 * Formats the Hero technical stream summary line:
 * e.g. `1080p HEVC · 3.8 GB · 3.7 Mbps · MKV` (`17_movie_detail_hero.png`)
 */
export function formatMediaTechSummary(
  item: EmbyItem,
  mediaSource?: EmbyMediaSource,
): string {
  const videoStream = mediaSource?.mediaStreams.find((s) => s.type === "Video");
  const res = resolveVideoResolutionLabel(videoStream, item);
  const rawCodec = videoStream?.codec ? videoStream.codec.toUpperCase() : "";
  const videoHeader = [res, rawCodec].filter(Boolean).join(" ");

  const hdrRange =
    videoStream?.videoRange &&
    videoStream.videoRange.toUpperCase() !== "SDR" &&
    !videoHeader.includes(videoStream.videoRange.toUpperCase())
      ? videoStream.videoRange.toUpperCase()
      : "";

  const sizeText = formatDetailBytes(mediaSource?.size ?? item.size);
  const bitrateVal = mediaSource?.bitrate ?? videoStream?.bitRate ?? item.bitrate;
  const bitrateText = bitrateVal && bitrateVal > 0 ? formatBitrate(bitrateVal) : "";
  const containerRaw = mediaSource?.container ?? item.container ?? "";
  const containerText = containerRaw
    ? containerRaw.split(",")[0].trim().toUpperCase()
    : "";

  return [videoHeader, hdrRange, sizeText, bitrateText, containerText]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Formats an Audio or Subtitle stream label for the Hero dropdown (`FLAC 5.1 (默认)`, `Chinese Simplified (默认 PGSSUB)`).
 */
export function formatStreamDropdownLabel(stream: EmbyMediaStream): string {
  if (stream.displayTitle && stream.displayTitle.trim()) {
    const dt = stream.displayTitle.trim();
    if (stream.isDefault && !dt.includes("默认") && !dt.toLowerCase().includes("default")) {
      return `${dt} (默认)`;
    }
    return dt;
  }

  const parts: string[] = [];
  if (stream.displayLanguage || stream.language) {
    parts.push(stream.displayLanguage || stream.language || "");
  }
  if (stream.title) {
    parts.push(stream.title);
  }
  if (stream.codec) {
    parts.push(stream.codec.toUpperCase());
  }
  if (stream.type === "Audio" && stream.channelLayout) {
    parts.push(stream.channelLayout);
  } else if (stream.type === "Audio" && stream.channels) {
    parts.push(`${stream.channels}ch`);
  }

  const base = parts.filter(Boolean).join(" ") || `轨道 #${stream.index}`;
  const flags: string[] = [];
  if (stream.isDefault) flags.push("默认");
  if (stream.isForced) flags.push("强制");
  if (stream.isExternal) flags.push("外挂");

  return flags.length > 0 ? `${base} (${flags.join(" ")})` : base;
}

/**
 * Formats Movie premiere date as `YYYY/MM/DD` (`17_movie_detail_hero.png`), fallback to `productionYear`.
 */
export function formatPremiereDate(item: EmbyItem): string {
  if (item.premiereDate) {
    const d = new Date(item.premiereDate);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      return `${yyyy}/${mm}/${dd}`;
    }
    const isoMatch = item.premiereDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[1]}/${isoMatch[2]}/${isoMatch[3]}`;
    }
  }
  return item.productionYear ? String(item.productionYear) : "";
}

/**
 * Formats Series year range (`2024–2025` or `2024`).
 */
export function formatSeriesYearRange(series: EmbyItem): string {
  const startYear =
    series.productionYear ??
    (series.premiereDate ? new Date(series.premiereDate).getFullYear() : undefined);
  if (!startYear || Number.isNaN(startYear)) return "";

  if (series.endDate) {
    const endYear = new Date(series.endDate).getFullYear();
    if (!Number.isNaN(endYear) && endYear > startYear) {
      return `${startYear}–${endYear}`;
    }
  }
  return String(startYear);
}

/**
 * Strips trailing `(YYYY)` / `（YYYY）` year tags and bracketed release noise (`[1080p]`, `[4K]`, etc.)
 * so Bilibili & DandanPlay receive a clean raw movie or series title.
 */
export function cleanMediaTitleForMatch(rawName?: string | null): string {
  const trimmed = (rawName ?? "").trim();
  if (!trimmed) return "";
  const cleaned = trimmed
    .replace(/\s*\[(?:4K|8K|2160[pP]|1440[pP]|1080[pP]|720[pP]|BD|BDRip|BluRay|WEB-DL|WEBRip|REMUX|HEVC|H264|H265|x264|x265)[^\]]*\]\s*$/gi, "")
    .replace(/\s*[(\uff08]\d{4}(?:\s*[-–—~]\s*(?:\d{4}|现在|至今))?[)\uff09]\s*$/u, "")
    .trim();
  return cleaned || trimmed;
}

/**
 * Formats `SxEy` code such as `S2E12` or `S1E1` for compact UI buttons.
 */
export function formatEpisodeCode(episode?: EmbyItem | null, fallbackSeasonNum?: number): string {
  if (!episode) return "S1E1";
  const sNum = episode.parentIndexNumber ?? fallbackSeasonNum ?? 1;
  const eNum = episode.indexNumber ?? 1;
  return `S${sNum}E${eNum}`;
}

/**
 * Formats zero-padded `S{season:02}E{episode:02} · {epName}` subtitle for `mpvApi.play` & `playlistQueue`
 * so player OSD & Bilibili/DandanPlay auto-matching always parse exact `(seasonNumber, episodeNumber)`.
 */
export function formatEpisodePlaySubTitle(
  episode?: EmbyItem | null,
  fallbackSeasonNum = 1,
  fallbackEpisodeNum = 1,
): string {
  const sNum = Math.max(0, episode?.parentIndexNumber ?? fallbackSeasonNum ?? 1);
  const eNum = Math.max(1, episode?.indexNumber ?? fallbackEpisodeNum ?? 1);
  const paddedCode = `S${String(sNum).padStart(2, "0")}E${String(eNum).padStart(2, "0")}`;
  const rawEpName = episode?.name?.trim() ?? "";
  // Avoid duplicating "S01E01 · S01E01" if Emby's episode name is already just the episode code
  if (!rawEpName || rawEpName.toUpperCase() === paddedCode) {
    return paddedCode;
  }
  return `${paddedCode} · ${rawEpName}`;
}

/**
 * Smart Resume Resolution for `SeriesDetailPage`:
 * 1. Explicit `initialEpisodeId` if present in `episodes`
 * 2. Most recently partially-watched episode (`playbackPositionTicks > 0`)
 * 3. First unplayed regular episode (`!played`, preferring non-Specials `parentIndexNumber !== 0`)
 * 4. First episode (`S1E1` / `episodes[0]`)
 */
export function pickSmartResumeEpisode(
  episodes: EmbyItem[],
  initialEpisodeId?: string,
): EmbyItem | undefined {
  if (episodes.length === 0) return undefined;

  if (initialEpisodeId) {
    const exact = episodes.find((ep) => ep.id === initialEpisodeId);
    if (exact) return exact;
  }

  const inProgress = episodes.filter((ep) => (ep.userData?.playbackPositionTicks ?? 0) > 0);
  if (inProgress.length > 0) {
    const sortedByRecent = [...inProgress].sort((a, b) => {
      const ta = a.userData?.lastPlayedDate ? Date.parse(a.userData.lastPlayedDate) : 0;
      const tb = b.userData?.lastPlayedDate ? Date.parse(b.userData.lastPlayedDate) : 0;
      if (tb !== ta) return tb - ta;
      return 0;
    });
    return sortedByRecent[0];
  }

  const regularUnplayed = episodes.find(
    (ep) => !ep.userData?.played && (ep.parentIndexNumber ?? 1) > 0,
  );
  if (regularUnplayed) return regularUnplayed;

  const anyUnplayed = episodes.find((ep) => !ep.userData?.played);
  if (anyUnplayed) return anyUnplayed;

  const firstRegular = episodes.find((ep) => (ep.parentIndexNumber ?? 1) > 0);
  return firstRegular ?? episodes[0];
}

/**
 * Computes percentage `[0..100]` of saved resume progress.
 */
export function computeResumeProgressPercent(
  positionTicks?: number | null,
  runTimeTicks?: number | null,
): number {
  if (!positionTicks || positionTicks <= 0) return 0;
  if (!runTimeTicks || runTimeTicks <= 0) return 18;
  const pct = (positionTicks / runTimeTicks) * 100;
  return Math.min(96, Math.max(8, pct));
}

/**
 * Builds deduplicated external links (`IMDb`, `TheMovieDb`, `TheTVDB`, `Trakt`, etc.)
 * from both `item.externalUrls` and `item.providerIds` (`20_movie_detail_media_info.png`).
 */
export function buildExternalLinks(item: EmbyItem): EmbyExternalUrl[] {
  const result: EmbyExternalUrl[] = [];
  const seenUrls = new Set<string>();
  const seenNames = new Set<string>();

  const addLink = (name: string, url: string) => {
    const cleanUrl = url.trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return;
    const normName = name.trim();
    if (seenUrls.has(cleanUrl) || seenNames.has(normName.toLowerCase())) return;
    seenUrls.add(cleanUrl);
    seenNames.add(normName.toLowerCase());
    result.push({ name: normName, url: cleanUrl });
  };

  for (const ext of item.externalUrls ?? []) {
    addLink(ext.name, ext.url);
  }

  const providers = item.providerIds ?? {};
  const getProvider = (key: string): string | undefined => {
    const matchKey = Object.keys(providers).find((k) => k.toLowerCase() === key.toLowerCase());
    return matchKey ? providers[matchKey] : undefined;
  };

  const imdbId = getProvider("Imdb");
  if (imdbId) {
    addLink("IMDb", `https://www.imdb.com/title/${encodeURIComponent(imdbId)}/`);
  }

  const tmdbId = getProvider("Tmdb");
  if (tmdbId) {
    const mediaKind = item.type === "Series" ? "tv" : "movie";
    addLink("TheMovieDb", `https://www.themoviedb.org/${mediaKind}/${encodeURIComponent(tmdbId)}`);
  }

  const tvdbId = getProvider("Tvdb");
  if (tvdbId) {
    addLink("TheTVDB", `https://thetvdb.com/dereferrer/series/${encodeURIComponent(tvdbId)}`);
  }

  if (imdbId && !seenNames.has("trakt")) {
    const traktKind = item.type === "Series" ? "shows" : "movies";
    addLink("Trakt", `https://trakt.tv/${traktKind}/${encodeURIComponent(imdbId)}`);
  }

  return result;
}

export async function openExternalSafe(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  try {
    await openUrl(url);
  } catch {
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }
}

export function formatMediaSourceSubheader(
  item: EmbyItem,
  mediaSource?: EmbyMediaSource,
): string {
  const container = (mediaSource?.container ?? item.container ?? "").toUpperCase();
  const size = formatDetailBytes(mediaSource?.size ?? item.size);
  const runtimeTicks = mediaSource?.runTimeTicks ?? item.runTimeTicks;
  const runtime =
    runtimeTicks && ticksToSeconds(runtimeTicks) > 0 ? formatChineseRuntime(runtimeTicks) : "";

  return [container, size, runtime].filter(Boolean).join(" · ");
}

export function parseIpcError(err: unknown): AppIpcError {
  if (err && typeof err === "object") {
    const maybe = err as Partial<AppIpcError>;
    if (typeof maybe.code === "string" && typeof maybe.message === "string") {
      return { code: maybe.code, message: maybe.message };
    }
    if (typeof maybe.message === "string") {
      const code = maybe.message.includes("MPV_NOT_FOUND") || maybe.message.includes("mpv.exe")
        ? "MPV_NOT_FOUND"
        : "UNKNOWN";
      return { code, message: maybe.message };
    }
  }
  if (typeof err === "string") {
    return {
      code: err.includes("MPV_NOT_FOUND") || err.includes("mpv.exe") ? "MPV_NOT_FOUND" : "UNKNOWN",
      message: err,
    };
  }
  return { code: "UNKNOWN", message: "操作失败，请检查网络连接或服务器状态" };
}

export function isMpvNotFoundError(code?: string, message?: string): boolean {
  if (code === "MPV_NOT_FOUND") return true;
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes("mpv_not_found") || (lower.includes("mpv.exe") && lower.includes("未检测"));
}
