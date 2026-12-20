/**
 * Shared mobile playback helpers: HLS/fMP4 URL rewriting, subtitle track collection,
 * preferred subtitle matching, and desktop-to-mobile setting mappers.
 */

import type {
  ExternalSubtitleTrack,
  ResolvedPlaybackSource,
  VideoZoomMode,
} from "@/types";

export type MobileFitMode = "contain" | "cover" | "fill";

/**
 * Rewrite non-natively-playable Emby `/Videos/{id}/original.{ext}` (e.g. MKV) URLs
 * to Emby's universal HLS fMP4 endpoint so iOS WKWebView / Android WebView can hardware-decode.
 */
export function buildMobilePlayableUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const pathname = parsed.pathname;
    if (/\.(m3u8|mp4|mov|m4v)$/i.test(pathname)) {
      return rawUrl;
    }
    if (/\/Videos\/[^/]+\/original\.[^/]+$/i.test(pathname)) {
      parsed.pathname = pathname.replace(/\/original\.[^/]+$/i, "/master.m3u8");
      // Always start HLS timeline at 00:00 and normalize segment timestamps (`CopyTimestamps=false`
      // + `BreakOnNonKeyFrames=true`) so seeking / skipping intro on MKV remuxes does not drift
      // `video.currentTime` away from the actual decoded video frame & ASS subtitle timestamps.
      parsed.searchParams.delete("StartTimeTicks");
      parsed.searchParams.delete("startTimeTicks");
      parsed.searchParams.set("CopyTimestamps", "false");
      parsed.searchParams.set("BreakOnNonKeyFrames", "true");
      parsed.searchParams.set("MinSegments", "2");
      parsed.searchParams.set("SegmentLength", "3");
      if (!parsed.searchParams.has("VideoCodec")) {
        parsed.searchParams.set("VideoCodec", "h264,hevc");
      }
      if (!parsed.searchParams.has("AudioCodec")) {
        parsed.searchParams.set("AudioCodec", "aac,mp3");
      }
      if (!parsed.searchParams.has("SegmentContainer")) {
        // Apple HLS requires fMP4 (`mp4`) for HEVC; MPEG-TS causes audio-only black screen on iOS/iPadOS.
        parsed.searchParams.set("SegmentContainer", "mp4");
      }
      if (!parsed.searchParams.has("TranscodingMaxAudioChannels")) {
        parsed.searchParams.set("TranscodingMaxAudioChannels", "2");
      }
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/**
 * Collect both external and embedded text subtitle streams from an Emby PlaybackInfo payload.
 * Preserves original `.ass` for ASS/SSA subtitles and requests `.vtt` for other text codecs.
 */
export function collectMobileSubtitles(
  info: ResolvedPlaybackSource,
  itemId: string,
  mediaSourceId: string,
): ExternalSubtitleTrack[] {
  const seen = new Set<number>();
  const merged: ExternalSubtitleTrack[] = info.externalSubtitles.map((sub) => {
    const isAss = Boolean(sub.codec && /^(ass|ssa)$/i.test(sub.codec));
    const fixedUrl =
      isAss && /\/Stream\.vtt(\?|$)/i.test(sub.url)
        ? sub.url.replace(/\/Stream\.vtt(\?|$)/i, "/Stream.ass$1")
        : sub.url;
    return fixedUrl !== sub.url ? { ...sub, url: fixedUrl } : sub;
  });
  merged.forEach((s) => seen.add(s.streamIndex));

  try {
    const parsedBase = new URL(info.streamUrl);
    const apiKey = parsedBase.searchParams.get("api_key") ?? "";
    const prefixMatch = parsedBase.pathname.match(/^(.*)\/Videos\//i);
    const basePrefix = prefixMatch ? prefixMatch[1] : "";

    for (const st of info.mediaSource.mediaStreams) {
      if (
        st.type === "Subtitle" &&
        !seen.has(st.index) &&
        st.codec &&
        !/pgs|dvd|vobsub|hdmv|dvb/i.test(st.codec)
      ) {
        const isAss = /^(ass|ssa)$/i.test(st.codec);
        const subExt = isAss ? "ass" : "vtt";
        const subUrl = `${parsedBase.origin}${basePrefix}/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${st.index}/Stream.${subExt}${apiKey ? `?api_key=${encodeURIComponent(apiKey)}` : ""}`;
        merged.push({
          streamIndex: st.index,
          title: st.displayTitle || st.title || st.language || `字幕 #${st.index}`,
          language: st.language,
          codec: st.codec,
          url: subUrl,
          isForced: st.isForced,
        });
        seen.add(st.index);
      }
    }
  } catch {
    // Ignore URL parse errors and return external subtitles collected so far
  }

  return merged;
}

/**
 * Resolve default subtitle stream index honoring `settings.player.preferredSubLang`.
 */
export function pickPreferredSubtitleIndex(
  tracks: ExternalSubtitleTrack[],
  preferredSubLang: string | undefined,
  explicitIndex?: number | null,
): number | null {
  if (explicitIndex != null && tracks.some((t) => t.streamIndex === explicitIndex)) {
    return explicitIndex;
  }
  const pref = (preferredSubLang || "default").toLowerCase();
  if (pref === "off" || tracks.length === 0) {
    return null;
  }
  if (pref !== "default") {
    const aliases: Record<string, string[]> = {
      chi: ["chi", "zho", "zh", "chs", "cht", "中文", "简", "繁"],
      jpn: ["jpn", "ja", "日"],
      eng: ["eng", "en", "英"],
      kor: ["kor", "ko", "韩"],
    };
    const tokens = aliases[pref] ?? [pref];
    const matched = tracks.find((t) => {
      const hay = `${t.language ?? ""} ${t.title ?? ""}`.toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    });
    if (matched) return matched.streamIndex;
  }
  return tracks[0]?.streamIndex ?? null;
}

/** Map desktop `VideoZoomMode` (`fit` | `crop` | `stretch`) to mobile CSS `object-fit` mode. */
export function mapZoomModeToFitMode(zoomMode: VideoZoomMode | undefined): MobileFitMode {
  if (zoomMode === "crop") return "cover";
  if (zoomMode === "stretch") return "fill";
  return "contain";
}

/** Convert `#AARRGGBB` setting color into CSS `rgba(...)`. */
export function argbHexToCss(argb: string | undefined, fallback: string): string {
  if (!argb) return fallback;
  const clean = argb.replace(/^#/, "").trim();
  if (clean.length === 8) {
    const a = parseInt(clean.slice(0, 2), 16) / 255;
    const r = parseInt(clean.slice(2, 4), 16);
    const g = parseInt(clean.slice(4, 6), 16);
    const b = parseInt(clean.slice(6, 8), 16);
    if (!Number.isNaN(a) && !Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
    }
  }
  if (clean.length === 6) {
    return `#${clean}`;
  }
  return fallback;
}
