import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isMobilePlatform } from "@/lib/platform";
import { mobilePlayerBus } from "@/lib/mobilePlayerBus";
import { embyApi } from "./embyApi";
import {
  MPV_EVENTS,
  type Anime4kPreset,
  type MpvEndedPayload,
  type MpvEpisodeChangedPayload,
  type MpvErrorPayload,
  type MpvPlayRequest,
  type MpvPlayerState,
  type MpvSessionInfo,
  type MpvStatsSnapshot,
  type MpvTrackItem,
  type SubtitleRuntimeOverrides,
  type TrackSelection,
  type VideoZoomMode,
} from "@/types";

function buildMobilePlayableUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const pathname = parsed.pathname;
    // Already HLS or natively playable MP4/MOV on iOS/Android WebView
    if (/\.(m3u8|mp4|mov|m4v)$/i.test(pathname)) {
      return rawUrl;
    }
    // Rewrite Emby `/Videos/{id}/original.{ext}` (e.g. .mkv) to Emby's universal HLS endpoint
    // so iOS WKWebView & Android WebView can hardware-decode via Emby Remux/HLS.
    if (/\/Videos\/[^/]+\/original\.[^/]+$/i.test(pathname)) {
      parsed.pathname = pathname.replace(/\/original\.[^/]+$/i, "/master.m3u8");
      if (!parsed.searchParams.has("VideoCodec")) {
        parsed.searchParams.set("VideoCodec", "h264,hevc");
      }
      if (!parsed.searchParams.has("AudioCodec")) {
        parsed.searchParams.set("AudioCodec", "aac,mp3");
      }
      if (!parsed.searchParams.has("SegmentContainer")) {
        // Apple HLS requires fMP4 (`mp4`) for HEVC video; MPEG-TS (`ts`) causes audio-only black screen on iOS/iPadOS.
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

export const mpvApi = {
  async play(request: MpvPlayRequest): Promise<MpvSessionInfo> {
    if (isMobilePlatform()) {
      let rawStreamUrl = request.streamUrl;
      let mediaSourceId = request.mediaSourceId;
      let playSessionId = request.playSessionId ?? `mobile-${Date.now()}`;
      let externalSubtitles = request.externalSubtitles ?? [];
      let defaultSubtitleIndex = request.subtitleStreamIndex ?? null;

      if (!rawStreamUrl || externalSubtitles.length === 0) {
        const info = await embyApi.getPlaybackInfo({
          itemId: request.itemId,
          mediaSourceId: request.mediaSourceId || undefined,
          audioStreamIndex: request.audioStreamIndex,
          subtitleStreamIndex: request.subtitleStreamIndex,
          startTimeTicks: request.startPositionTicks,
        });
        if (!rawStreamUrl) {
          rawStreamUrl = info.streamUrl;
        }
        mediaSourceId = info.mediaSource.id || mediaSourceId;
        playSessionId = info.playSessionId || playSessionId;

        // Collect both external subtitles and embedded text subtitles as Emby WebVTT URLs
        const seen = new Set<number>();
        const merged = [...info.externalSubtitles];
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
              const subUrl = `${parsedBase.origin}${basePrefix}/Videos/${encodeURIComponent(request.itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${st.index}/Stream.${subExt}${apiKey ? `?api_key=${encodeURIComponent(apiKey)}` : ""}`;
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
          // ignore URL parse errors
        }
        externalSubtitles = merged;
        if (defaultSubtitleIndex === null && info.mediaSource.defaultSubtitleStreamIndex != null) {
          defaultSubtitleIndex = info.mediaSource.defaultSubtitleStreamIndex;
        }
      }

      const streamUrl = buildMobilePlayableUrl(rawStreamUrl);

      const sessionId = `mobile-session-${Date.now()}`;
      mobilePlayerBus.open({
        sessionId,
        itemId: request.itemId,
        mediaSourceId,
        playSessionId,
        streamUrl,
        title: request.title,
        subTitle: request.subTitle,
        year: request.year,
        startPositionSec: (request.startPositionTicks ?? 0) / 10_000_000,
        durationSec: request.durationTicks ? request.durationTicks / 10_000_000 : undefined,
        externalSubtitles,
        defaultSubtitleIndex,
        playlistQueue: request.playlistQueue,
        initialPlaylistIndex: request.initialPlaylistIndex,
      });

      return {
        sessionId,
        playerMode: "embedded_osd",
        ipcPipeName: "",
        portableConfigDir: "",
        mpvExecutable: "html5-video",
        itemId: request.itemId,
        mediaSourceId,
        playSessionId,
        title: request.title,
        subTitle: request.subTitle,
        year: request.year,
        logoUrl: request.logoUrl,
      };
    }

    return invoke<MpvSessionInfo>("mpv_play", { request });
  },

  stop(): Promise<void> {
    if (isMobilePlatform()) {
      mobilePlayerBus.close();
      return Promise.resolve();
    }
    return invoke<void>("mpv_stop");
  },

  setPause(paused: boolean): Promise<void> {
    return invoke<void>("mpv_set_pause", { paused });
  },

  togglePause(): Promise<boolean> {
    return invoke<boolean>("mpv_toggle_pause");
  },

  beginWindowDrag(): Promise<void> {
    return invoke<void>("mpv_begin_window_drag");
  },

  seek(seconds: number, relative = false): Promise<void> {
    return invoke<void>("mpv_seek", { seconds, relative });
  },

  setVolume(volume: number, muted?: boolean): Promise<void> {
    return invoke<void>("mpv_set_volume", {
      volume,
      muted: muted ?? null,
    });
  },

  setSpeed(speed: number): Promise<void> {
    return invoke<void>("mpv_set_speed", { speed });
  },

  setTracks(options: {
    audio?: TrackSelection;
    subtitle?: TrackSelection;
    secondarySubtitle?: TrackSelection;
  }): Promise<void> {
    return invoke<void>("mpv_set_tracks", {
      audio: options.audio ?? null,
      subtitle: options.subtitle ?? null,
      secondarySubtitle: options.secondarySubtitle ?? null,
    });
  },

  setZoomMode(mode: VideoZoomMode): Promise<void> {
    return invoke<void>("mpv_set_zoom_mode", { mode });
  },

  setShaderPreset(preset: Anime4kPreset): Promise<void> {
    return invoke<void>("mpv_set_shader_preset", { preset });
  },

  setSubtitleStyle(overrides: SubtitleRuntimeOverrides): Promise<void> {
    return invoke<void>("mpv_set_subtitle_style", { overrides });
  },

  toggleFullscreen(): Promise<boolean> {
    return invoke<boolean>("mpv_toggle_fullscreen");
  },

  focusOsd(): Promise<void> {
    return invoke<void>("mpv_focus_osd");
  },

  getState(): Promise<MpvPlayerState | null> {
    return invoke<MpvPlayerState | null>("mpv_get_state");
  },

  getStats(): Promise<MpvStatsSnapshot | null> {
    return invoke<MpvStatsSnapshot | null>("mpv_get_stats");
  },

  command(args: unknown[]): Promise<unknown> {
    return invoke<unknown>("mpv_command", { args });
  },

  onSessionStarted(handler: (info: MpvSessionInfo) => void): Promise<UnlistenFn> {
    return listen<MpvSessionInfo>(MPV_EVENTS.SESSION_STARTED, (e) => handler(e.payload));
  },

  onStateChanged(handler: (state: MpvPlayerState) => void): Promise<UnlistenFn> {
    return listen<MpvPlayerState>(MPV_EVENTS.STATE_CHANGED, (e) => handler(e.payload));
  },

  onTracksChanged(handler: (tracks: MpvTrackItem[]) => void): Promise<UnlistenFn> {
    return listen<MpvTrackItem[]>(MPV_EVENTS.TRACKS_CHANGED, (e) => handler(e.payload));
  },

  onStatsUpdated(handler: (stats: MpvStatsSnapshot) => void): Promise<UnlistenFn> {
    return listen<MpvStatsSnapshot>(MPV_EVENTS.STATS_UPDATED, (e) => handler(e.payload));
  },

  onEpisodeChanged(
    handler: (changed: MpvEpisodeChangedPayload) => void,
  ): Promise<UnlistenFn> {
    return listen<MpvEpisodeChangedPayload>(MPV_EVENTS.EPISODE_CHANGED, (e) =>
      handler(e.payload),
    );
  },

  onEpisodeEnded(handler: (ended: MpvEndedPayload) => void): Promise<UnlistenFn> {
    return listen<MpvEndedPayload>(MPV_EVENTS.EPISODE_ENDED, (e) => handler(e.payload));
  },

  onError(handler: (err: MpvErrorPayload) => void): Promise<UnlistenFn> {
    return listen<MpvErrorPayload>(MPV_EVENTS.ERROR, (e) => handler(e.payload));
  },
};
