import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isMobilePlatform } from "@/lib/platform";
import { mobilePlayerBus } from "@/lib/mobilePlayerBus";
import { buildMobilePlayableUrl, collectMobileSubtitles } from "@/lib/mobileMedia";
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
        externalSubtitles = collectMobileSubtitles(info, request.itemId, mediaSourceId);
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
