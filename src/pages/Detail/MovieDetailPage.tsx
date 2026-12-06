import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { formatChineseRuntime } from "@/lib/format";
import {
  embyApi,
  mpvApi,
  resolveBackdropUrl,
  resolveLogoUrl,
} from "@/services";
import { useAppStore } from "@/stores/AppStore";
import type {
  EmbyItem,
  MpvPlayRequest,
  MpvSessionInfo,
} from "@/types";
import { CastSection } from "./CastSection";
import { DetailHeroSection } from "./DetailHeroSection";
import { MediaInfoSection } from "./MediaInfoSection";
import {
  ActivePlaybackBanner,
  PlaybackErrorModal,
  type PlaybackErrorModalState,
} from "./PlaybackStatusOverlay";
import {
  TRACK_OFF_INDEX,
  cleanMediaTitleForMatch,
  formatMediaTechSummary,
  formatPremiereDate,
  loadSavedTrackPreference,
  parseIpcError,
  resolveInitialTrackSelection,
  saveTrackPreference,
} from "./detailHelpers";

interface MovieDetailPageProps {
  itemId: string;
}

/**
 * Movie Detail View (`17_movie_detail_hero.png` – `23_movie_detail_subtitle_dropdown.png`)
 * Phase 2 owner: `ui-detail` (`src/pages/Detail/**`).
 */
export const MovieDetailPage: React.FC<MovieDetailPageProps> = ({ itemId }) => {
  const {
    activeServer,
    settings,
    pushRoute,
    openSettings,
    setActivePlayerSession,
  } = useAppStore();

  const [movie, setMovie] = useState<EmbyItem | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Selected MediaSource & Audio/Subtitle stream indices (`null` = 关闭)
  const [selectedMediaSourceId, setSelectedMediaSourceId] = useState<string>("");
  const [selectedAudioIndex, setSelectedAudioIndex] = useState<number | null>(null);
  const [selectedSubtitleIndex, setSelectedSubtitleIndex] = useState<number | null>(null);

  // Optimistic toggle & playback states
  const [togglingPlayed, setTogglingPlayed] = useState(false);
  const [togglingFavorite, setTogglingFavorite] = useState(false);
  const [launchingPlayback, setLaunchingPlayback] = useState(false);
  const [stoppingPlayback, setStoppingPlayback] = useState(false);
  const [localSession, setLocalSession] = useState<MpvSessionInfo | null>(null);
  const [playbackError, setPlaybackError] = useState<PlaybackErrorModalState | null>(null);

  const localSessionRef = useRef<MpvSessionInfo | null>(null);
  localSessionRef.current = localSession;

  const hydrateTracksForMovie = useCallback(
    (loadedItem: EmbyItem) => {
      const saved = loadSavedTrackPreference(
        activeServer?.id,
        loadedItem.id,
        settings.library.itemPreferences,
      );
      const resolved = resolveInitialTrackSelection(
        loadedItem,
        saved,
        settings.player.preferredAudioLang,
        settings.player.preferredSubLang,
      );
      setSelectedMediaSourceId(resolved.mediaSourceId);
      setSelectedAudioIndex(resolved.audioStreamIndex);
      setSelectedSubtitleIndex(resolved.subtitleStreamIndex);
    },
    [
      activeServer?.id,
      settings.library.itemPreferences,
      settings.player.preferredAudioLang,
      settings.player.preferredSubLang,
    ],
  );

  const fetchMovieDetail = useCallback(
    async (options?: { silent?: boolean; preserveTracks?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const detail = await embyApi.getItemDetail(itemId);
        setMovie(detail);
        if (!options?.preserveTracks) {
          hydrateTracksForMovie(detail);
        }
      } catch (err) {
        if (!options?.silent) {
          setLoadError(parseIpcError(err).message);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [itemId, hydrateTracksForMovie],
  );

  useEffect(() => {
    void fetchMovieDetail();
  }, [fetchMovieDetail]);

  // Check if mpv is already playing this movie on mount
  useEffect(() => {
    let cancelled = false;
    void mpvApi
      .getState()
      .then((st) => {
        if (!cancelled && st && st.itemId === itemId) {
          setLocalSession({
            sessionId: st.sessionId,
            playerMode: st.playerMode,
            ipcPipeName: "",
            portableConfigDir: "",
            mpvExecutable: "",
            itemId: st.itemId,
            mediaSourceId: "",
            playSessionId: "",
            title: st.title,
            subTitle: st.subTitle,
            year: st.year,
            logoUrl: st.logoUrl,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [itemId]);

  // Subscribe to `mpv://episode-ended` & `mpv://error` for live progress refresh & error handling
  useEffect(() => {
    let refreshTimer: number | undefined;
    let unlistenEnded: (() => void) | undefined;
    let unlistenError: (() => void) | undefined;
    let disposed = false;

    void mpvApi
      .onEpisodeEnded((ended) => {
        if (disposed) return;
        const activeSess = localSessionRef.current;
        if (ended.itemId === itemId || (activeSess && ended.sessionId === activeSess.sessionId)) {
          setLocalSession(null);
          void fetchMovieDetail({ silent: true, preserveTracks: true });
          // Follow-up refresh once Emby finishes committing Stopped progress ticks
          refreshTimer = window.setTimeout(() => {
            void fetchMovieDetail({ silent: true, preserveTracks: true });
          }, 650);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenEnded = fn;
      })
      .catch(() => undefined);

    void mpvApi
      .onError((errPayload) => {
        if (disposed) return;
        setLocalSession(null);
        setPlaybackError({
          code: errPayload.code || "MPV_ERROR",
          message: errPayload.message || "mpv 播放发生错误",
        });
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenError = fn;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      unlistenEnded?.();
      unlistenError?.();
    };
  }, [itemId, fetchMovieDetail]);

  const activeMediaSource = useMemo(() => {
    if (!movie) return undefined;
    const list = movie.mediaSources ?? [];
    return list.find((s) => s.id === selectedMediaSourceId) ?? list[0];
  }, [movie, selectedMediaSourceId]);

  const audioStreams = useMemo(
    () => (activeMediaSource?.mediaStreams ?? []).filter((s) => s.type === "Audio"),
    [activeMediaSource],
  );

  const subtitleStreams = useMemo(
    () => (activeMediaSource?.mediaStreams ?? []).filter((s) => s.type === "Subtitle"),
    [activeMediaSource],
  );

  const persistSelection = useCallback(
    (msId: string, audioIdx: number | null, subIdx: number | null) => {
      if (!movie) return;
      saveTrackPreference(activeServer?.id, movie.id, {
        mediaSourceId: msId,
        audioStreamIndex: audioIdx,
        subtitleStreamIndex: subIdx,
      });
    },
    [activeServer?.id, movie],
  );

  const handleSelectMediaSource = (nextSourceId: string) => {
    if (!movie) return;
    setSelectedMediaSourceId(nextSourceId);

    const nextSource = (movie.mediaSources ?? []).find((s) => s.id === nextSourceId);
    const resolved = resolveInitialTrackSelection(
      movie,
      { mediaSourceId: nextSource?.id ?? nextSourceId },
      settings.player.preferredAudioLang,
      settings.player.preferredSubLang,
    );
    setSelectedAudioIndex(resolved.audioStreamIndex);
    setSelectedSubtitleIndex(resolved.subtitleStreamIndex);
    persistSelection(nextSourceId, resolved.audioStreamIndex, resolved.subtitleStreamIndex);
  };

  const handleSelectAudio = (nextAudio: number | null) => {
    setSelectedAudioIndex(nextAudio);
    persistSelection(selectedMediaSourceId, nextAudio, selectedSubtitleIndex);
  };

  const handleSelectSubtitle = (nextSub: number | null) => {
    setSelectedSubtitleIndex(nextSub);
    persistSelection(selectedMediaSourceId, selectedAudioIndex, nextSub);
  };

  const handleTogglePlayed = async () => {
    if (!movie || togglingPlayed) return;
    const prevUserData = movie.userData;
    const nextPlayed = !prevUserData.played;

    setTogglingPlayed(true);
    setMovie((prev) =>
      prev
        ? {
            ...prev,
            userData: {
              ...prev.userData,
              played: nextPlayed,
              playbackPositionTicks: nextPlayed ? 0 : prev.userData.playbackPositionTicks,
            },
          }
        : prev,
    );

    try {
      const updatedUserData = await embyApi.togglePlayed(movie.id, nextPlayed);
      setMovie((prev) => (prev ? { ...prev, userData: updatedUserData } : prev));
    } catch {
      setMovie((prev) => (prev ? { ...prev, userData: prevUserData } : prev));
    } finally {
      setTogglingPlayed(false);
    }
  };

  const handleToggleFavorite = async () => {
    if (!movie || togglingFavorite) return;
    const prevUserData = movie.userData;
    const nextFav = !prevUserData.isFavorite;

    setTogglingFavorite(true);
    setMovie((prev) =>
      prev
        ? {
            ...prev,
            userData: { ...prev.userData, isFavorite: nextFav },
          }
        : prev,
    );

    try {
      const updatedUserData = await embyApi.toggleFavorite(movie.id, nextFav);
      setMovie((prev) => (prev ? { ...prev, userData: updatedUserData } : prev));
    } catch {
      setMovie((prev) => (prev ? { ...prev, userData: prevUserData } : prev));
    } finally {
      setTogglingFavorite(false);
    }
  };

  const launchMoviePlayback = async (options?: {
    fromStart?: boolean;
  }) => {
    if (!movie || launchingPlayback) return;
    setLaunchingPlayback(true);
    setPlaybackError(null);

    const startTicks = options?.fromStart
      ? 0
      : (movie.userData?.playbackPositionTicks ?? 0);

    const logoUrl = resolveLogoUrl(activeServer, movie);
    const backdropUrl = resolveBackdropUrl(activeServer, movie);
    const cleanTitle = cleanMediaTitleForMatch(movie.name);

    const request: MpvPlayRequest = {
      itemId: movie.id,
      mediaSourceId: activeMediaSource?.id ?? movie.id,
      title: cleanTitle,
      subTitle: movie.productionYear ? String(movie.productionYear) : undefined,
      year: movie.productionYear,
      logoUrl,
      backdropUrl,
      startPositionTicks: startTicks,
      durationTicks: activeMediaSource?.runTimeTicks ?? movie.runTimeTicks,
      audioStreamIndex:
        audioStreams.length > 0 ? (selectedAudioIndex ?? TRACK_OFF_INDEX) : undefined,
      subtitleStreamIndex:
        subtitleStreams.length > 0 ? (selectedSubtitleIndex ?? TRACK_OFF_INDEX) : undefined,
    };

    try {
      const session = await mpvApi.play(request);
      const maybeWindowLabel = (session as MpvSessionInfo & { windowLabel?: string })
        .windowLabel;
      if (maybeWindowLabel === "main") {
        setActivePlayerSession(session);
      } else {
        setLocalSession(session);
      }
    } catch (err) {
      const parsed = parseIpcError(err);
      setPlaybackError({
        code: parsed.code,
        message: parsed.message,
      });
    } finally {
      setLaunchingPlayback(false);
    }
  };

  const handleStopPlayback = async () => {
    if (stoppingPlayback) return;
    setStoppingPlayback(true);
    try {
      await mpvApi.stop();
      setLocalSession(null);
      void fetchMovieDetail({ silent: true, preserveTracks: true });
    } catch {
      // Ignore stop errors
    } finally {
      setStoppingPlayback(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-full bg-[#0B1118] px-[44px] pt-[186px]">
        <div className="grid grid-cols-[224px_minmax(0,1fr)] items-end gap-[36px]">
          <div className="space-y-3">
            <div className="h-[88px] w-[190px] animate-pulse rounded-xl bg-white/[0.06]" />
            <div className="grid grid-cols-3 gap-[10px]">
              <div className="h-[34px] animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-[34px] animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-[34px] animate-pulse rounded-full bg-white/[0.06]" />
            </div>
            <div className="h-[42px] w-[224px] animate-pulse rounded-full bg-white/[0.10]" />
          </div>

          <div className="space-y-3.5">
            <div className="h-5 w-72 animate-pulse rounded-md bg-white/[0.06]" />
            <div className="h-4 w-56 animate-pulse rounded-md bg-white/[0.05]" />
            <div className="grid max-w-[736px] grid-cols-3 gap-[14px] pt-1">
              <div className="h-[36px] animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-[36px] animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-[36px] animate-pulse rounded-full bg-white/[0.06]" />
            </div>
            <div className="h-16 max-w-[820px] animate-pulse rounded-xl bg-white/[0.04]" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !movie) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FF5A5F]/15 text-[#FF5A5F]">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-[18px] font-bold text-[#F5F7FA]">无法加载影片详情</h2>
        <p className="mt-2 max-w-md text-[13px] text-white/60">
          {loadError ?? "未找到对应的媒体条目，请检查 Emby 服务器连接状态。"}
        </p>
        <button
          type="button"
          onClick={() => void fetchMovieDetail()}
          className="mt-5 inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.08] px-[26px] text-[13px] font-medium text-[#F5F7FA] transition hover:bg-white/[0.14]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重试
        </button>
      </div>
    );
  }

  const backdropUrl = resolveBackdropUrl(activeServer, movie, 1920);
  const logoUrl = resolveLogoUrl(activeServer, movie, 640);
  const runtimeTicks = activeMediaSource?.runTimeTicks ?? movie.runTimeTicks;
  const runtimeText = formatChineseRuntime(runtimeTicks);
  const dateText = formatPremiereDate(movie);
  const techSummary = formatMediaTechSummary(movie, activeMediaSource);

  return (
    <div className="relative min-h-full bg-[#0B1118] text-[#F5F7FA]">
      <DetailHeroSection
        title={movie.name}
        backdropUrl={backdropUrl}
        logoUrl={logoUrl}
        detailTitleStyle={settings.library.detailTitleStyle}
        communityRating={movie.communityRating}
        officialRating={movie.officialRating}
        dateOrYearText={dateText}
        runtimeText={runtimeText}
        genres={movie.genres ?? []}
        onGenreClick={(genre) => pushRoute({ kind: "search", initialKeyword: genre })}
        techSummary={techSummary}
        mediaSources={movie.mediaSources ?? []}
        selectedMediaSourceId={selectedMediaSourceId}
        onSelectMediaSource={handleSelectMediaSource}
        audioStreams={audioStreams}
        selectedAudioIndex={selectedAudioIndex}
        onSelectAudio={handleSelectAudio}
        subtitleStreams={subtitleStreams}
        selectedSubtitleIndex={selectedSubtitleIndex}
        onSelectSubtitle={handleSelectSubtitle}
        alwaysShowSubtitleColumn={true}
        overview={movie.overview}
        played={Boolean(movie.userData?.played)}
        isFavorite={Boolean(movie.userData?.isFavorite)}
        togglingPlayed={togglingPlayed}
        togglingFavorite={togglingFavorite}
        onTogglePlayed={() => void handleTogglePlayed()}
        onToggleFavorite={() => void handleToggleFavorite()}
        onRefresh={() => void fetchMovieDetail({ preserveTracks: false })}
        positionTicks={movie.userData?.playbackPositionTicks ?? 0}
        runTimeTicks={runtimeTicks}
        launchingPlayback={launchingPlayback}
        onPlayResume={() => void launchMoviePlayback({ fromStart: false })}
        onPlayFromStart={() => void launchMoviePlayback({ fromStart: true })}
      />

      <CastSection people={movie.people ?? []} server={activeServer} />

      <MediaInfoSection
        metadataItem={movie}
        mediaItem={movie}
        mediaSource={activeMediaSource}
        selectedAudioIndex={selectedAudioIndex}
        selectedSubtitleIndex={selectedSubtitleIndex}
        onSelectAudio={(idx) => handleSelectAudio(idx)}
        onSelectSubtitle={(idx) => handleSelectSubtitle(idx)}
        onChipClick={(kw) => pushRoute({ kind: "search", initialKeyword: kw })}
      />

      <ActivePlaybackBanner
        session={localSession}
        stopping={stoppingPlayback}
        onStop={() => void handleStopPlayback()}
      />

      <PlaybackErrorModal
        error={playbackError}
        onClose={() => setPlaybackError(null)}
        onOpenSettings={openSettings}
      />
    </div>
  );
};
