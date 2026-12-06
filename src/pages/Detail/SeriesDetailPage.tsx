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
  MpvPlaylistEntry,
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
import { SeriesEpisodeSection } from "./SeriesEpisodeSection";
import {
  TRACK_OFF_INDEX,
  cleanMediaTitleForMatch,
  formatEpisodeCode,
  formatEpisodePlaySubTitle,
  formatMediaTechSummary,
  formatSeriesYearRange,
  loadSavedTrackPreference,
  parseIpcError,
  pickSmartResumeEpisode,
  resolveInitialTrackSelection,
  saveTrackPreference,
} from "./detailHelpers";

interface SeriesDetailPageProps {
  seriesId: string;
  initialSeasonId?: string;
  initialEpisodeId?: string;
}

interface ActiveQueueBatchMeta {
  queuedIds: Set<string>;
  lastBatchItemId?: string;
  queueLength: number;
}

/**
 * Series Detail & Episode Picker View (`26_series_detail_hero.png` – `30_series_cast.png`)
 * Phase 2 + Iteration 2 owner: `ui-detail` (`src/pages/Detail/**`).
 */
export const SeriesDetailPage: React.FC<SeriesDetailPageProps> = ({
  seriesId,
  initialSeasonId,
  initialEpisodeId,
}) => {
  const {
    activeServer,
    settings,
    pushRoute,
    openSettings,
    setActivePlayerSession,
  } = useAppStore();

  const [series, setSeries] = useState<EmbyItem | null>(null);
  const [seasons, setSeasons] = useState<EmbyItem[]>([]);
  const [allEpisodes, setAllEpisodes] = useState<EmbyItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("");
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>("");

  // Active episode's track selections (`null` = 关闭)
  const [selectedMediaSourceId, setSelectedMediaSourceId] = useState<string>("");
  const [selectedAudioIndex, setSelectedAudioIndex] = useState<number | null>(null);
  const [selectedSubtitleIndex, setSelectedSubtitleIndex] = useState<number | null>(null);

  const [togglingPlayed, setTogglingPlayed] = useState(false);
  const [togglingFavorite, setTogglingFavorite] = useState(false);
  const [launchingPlayback, setLaunchingPlayback] = useState(false);
  const [stoppingPlayback, setStoppingPlayback] = useState(false);
  const [localSession, setLocalSession] = useState<MpvSessionInfo | null>(null);
  const [playbackError, setPlaybackError] = useState<PlaybackErrorModalState | null>(null);

  const localSessionRef = useRef<MpvSessionInfo | null>(null);
  localSessionRef.current = localSession;

  const activeQueueBatchRef = useRef<ActiveQueueBatchMeta>({
    queuedIds: new Set<string>(),
    lastBatchItemId: undefined,
    queueLength: 0,
  });

  const applyTracksForEpisode = useCallback(
    (episode: EmbyItem | undefined) => {
      if (!episode) {
        setSelectedMediaSourceId("");
        setSelectedAudioIndex(null);
        setSelectedSubtitleIndex(null);
        return;
      }

      // Check episode-specific saved preference first, then series-level fallback
      const savedEp = loadSavedTrackPreference(
        activeServer?.id,
        episode.id,
        settings.library.itemPreferences,
      );
      const savedSeries = loadSavedTrackPreference(
        activeServer?.id,
        seriesId,
        settings.library.itemPreferences,
      );

      const resolved = resolveInitialTrackSelection(
        episode,
        savedEp ?? {
          audioStreamIndex: savedSeries?.audioStreamIndex,
          subtitleStreamIndex: savedSeries?.subtitleStreamIndex,
        },
        settings.player.preferredAudioLang,
        settings.player.preferredSubLang,
      );

      setSelectedMediaSourceId(resolved.mediaSourceId);
      setSelectedAudioIndex(resolved.audioStreamIndex);
      setSelectedSubtitleIndex(resolved.subtitleStreamIndex);
    },
    [
      activeServer?.id,
      seriesId,
      settings.library.itemPreferences,
      settings.player.preferredAudioLang,
      settings.player.preferredSubLang,
    ],
  );

  /**
   * Loads Series detail, Seasons, and All Episodes in parallel, resolving the Smart Resume episode.
   */
  const fetchSeriesAll = useCallback(
    async (options?: { silent?: boolean; keepCurrentSelection?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
        setLoadError(null);
      }

      try {
        const [seriesDetail, loadedSeasons, loadedEpisodes] = await Promise.all([
          embyApi.getItemDetail(seriesId),
          embyApi.getSeasons(seriesId).catch(() => [] as EmbyItem[]),
          embyApi.getEpisodes(seriesId).catch(() => [] as EmbyItem[]),
        ]);

        setSeries(seriesDetail);
        setSeasons(loadedSeasons);
        setAllEpisodes(loadedEpisodes);

        if (options?.keepCurrentSelection) {
          return { seriesDetail, loadedSeasons, loadedEpisodes };
        }

        // Smart Resume Resolution across episodes
        const candidatePool =
          initialSeasonId && !initialEpisodeId
            ? loadedEpisodes.filter(
                (ep) => ep.seasonId === initialSeasonId || ep.parentId === initialSeasonId,
              )
            : loadedEpisodes;

        const resumeEp =
          pickSmartResumeEpisode(
            candidatePool.length > 0 ? candidatePool : loadedEpisodes,
            initialEpisodeId,
          ) ?? loadedEpisodes[0];

        const resolvedSeasonId =
          (resumeEp?.seasonId || resumeEp?.parentId) ??
          initialSeasonId ??
          loadedSeasons.find((s) => (s.indexNumber ?? 1) > 0)?.id ??
          loadedSeasons[0]?.id ??
          "";

        setSelectedSeasonId(resolvedSeasonId);
        if (resumeEp) {
          setSelectedEpisodeId(resumeEp.id);
          applyTracksForEpisode(resumeEp);
        }

        return { seriesDetail, loadedSeasons, loadedEpisodes };
      } catch (err) {
        if (!options?.silent) {
          setLoadError(parseIpcError(err).message);
        }
        return null;
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [seriesId, initialSeasonId, initialEpisodeId, applyTracksForEpisode],
  );

  useEffect(() => {
    void fetchSeriesAll();
  }, [fetchSeriesAll]);

  // Episodes belonging to the active season
  const seasonEpisodes = useMemo(() => {
    if (!selectedSeasonId || seasons.length === 0) {
      return allEpisodes;
    }
    const activeSeasonObj = seasons.find((s) => s.id === selectedSeasonId);
    return allEpisodes.filter((ep) => {
      if (ep.seasonId && ep.seasonId === selectedSeasonId) return true;
      if (ep.parentId && ep.parentId === selectedSeasonId) return true;
      if (
        activeSeasonObj &&
        typeof activeSeasonObj.indexNumber === "number" &&
        ep.parentIndexNumber === activeSeasonObj.indexNumber
      ) {
        return true;
      }
      return false;
    });
  }, [allEpisodes, seasons, selectedSeasonId]);

  const selectedEpisode = useMemo(() => {
    return (
      allEpisodes.find((ep) => ep.id === selectedEpisodeId) ??
      seasonEpisodes[0] ??
      allEpisodes[0]
    );
  }, [allEpisodes, seasonEpisodes, selectedEpisodeId]);

  // Lazy enrich episode detail if `mediaSources` was omitted on bulk episode list
  useEffect(() => {
    if (!selectedEpisode || (selectedEpisode.mediaSources?.length ?? 0) > 0) {
      return;
    }
    let cancelled = false;
    void embyApi
      .getItemDetail(selectedEpisode.id)
      .then((fullEp) => {
        if (cancelled) return;
        setAllEpisodes((prev) =>
          prev.map((ep) => (ep.id === fullEp.id ? fullEp : ep)),
        );
        applyTracksForEpisode(fullEp);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [selectedEpisode, applyTracksForEpisode]);

  const activeMediaSource = useMemo(() => {
    if (!selectedEpisode) return undefined;
    const sources = selectedEpisode.mediaSources ?? [];
    return sources.find((s) => s.id === selectedMediaSourceId) ?? sources[0];
  }, [selectedEpisode, selectedMediaSourceId]);

  const audioStreams = useMemo(
    () => (activeMediaSource?.mediaStreams ?? []).filter((s) => s.type === "Audio"),
    [activeMediaSource],
  );

  const subtitleStreams = useMemo(
    () => (activeMediaSource?.mediaStreams ?? []).filter((s) => s.type === "Subtitle"),
    [activeMediaSource],
  );

  const persistEpisodeSelection = useCallback(
    (epId: string, msId: string, audioIdx: number | null, subIdx: number | null) => {
      if (!epId) return;
      saveTrackPreference(activeServer?.id, epId, {
        mediaSourceId: msId,
        audioStreamIndex: audioIdx,
        subtitleStreamIndex: subIdx,
      });
      // Also store audio/sub continuity hint at series scope
      saveTrackPreference(activeServer?.id, seriesId, {
        audioStreamIndex: audioIdx,
        subtitleStreamIndex: subIdx,
      });
    },
    [activeServer?.id, seriesId],
  );

  const handleSelectSeason = (nextSeasonId: string) => {
    setSelectedSeasonId(nextSeasonId);
    const targetSeason = seasons.find((s) => s.id === nextSeasonId);
    const nextSeasonEps = allEpisodes.filter((ep) => {
      if (ep.seasonId === nextSeasonId || ep.parentId === nextSeasonId) return true;
      if (
        targetSeason &&
        typeof targetSeason.indexNumber === "number" &&
        ep.parentIndexNumber === targetSeason.indexNumber
      ) {
        return true;
      }
      return false;
    });

    if (nextSeasonEps.length > 0) {
      const smartInSeason = pickSmartResumeEpisode(nextSeasonEps) ?? nextSeasonEps[0];
      setSelectedEpisodeId(smartInSeason.id);
      applyTracksForEpisode(smartInSeason);
    }
  };

  const handleSelectEpisode = (episode: EmbyItem) => {
    setSelectedEpisodeId(episode.id);
    if (episode.seasonId && episode.seasonId !== selectedSeasonId) {
      setSelectedSeasonId(episode.seasonId);
    }
    applyTracksForEpisode(episode);
  };

  const handleSelectMediaSource = (nextSourceId: string) => {
    if (!selectedEpisode) return;
    setSelectedMediaSourceId(nextSourceId);

    const resolved = resolveInitialTrackSelection(
      selectedEpisode,
      { mediaSourceId: nextSourceId },
      settings.player.preferredAudioLang,
      settings.player.preferredSubLang,
    );
    setSelectedAudioIndex(resolved.audioStreamIndex);
    setSelectedSubtitleIndex(resolved.subtitleStreamIndex);
    persistEpisodeSelection(
      selectedEpisode.id,
      nextSourceId,
      resolved.audioStreamIndex,
      resolved.subtitleStreamIndex,
    );
  };

  const handleSelectAudio = (nextAudio: number | null) => {
    setSelectedAudioIndex(nextAudio);
    if (selectedEpisode) {
      persistEpisodeSelection(
        selectedEpisode.id,
        selectedMediaSourceId,
        nextAudio,
        selectedSubtitleIndex,
      );
    }
  };

  const handleSelectSubtitle = (nextSub: number | null) => {
    setSelectedSubtitleIndex(nextSub);
    if (selectedEpisode) {
      persistEpisodeSelection(
        selectedEpisode.id,
        selectedMediaSourceId,
        selectedAudioIndex,
        nextSub,
      );
    }
  };

  /**
   * Resolves track params (`mediaSourceId`, `audioStreamIndex`, `subtitleStreamIndex`, `durationTicks`)
   * for any episode in the season, honoring saved per-episode / per-series preferences.
   */
  const resolveTracksForQueuedEpisode = useCallback(
    (ep: EmbyItem) => {
      if (ep.id === selectedEpisode?.id && activeMediaSource) {
        return {
          mediaSourceId: activeMediaSource.id,
          durationTicks: activeMediaSource.runTimeTicks ?? ep.runTimeTicks,
          audioStreamIndex:
            audioStreams.length > 0 ? (selectedAudioIndex ?? TRACK_OFF_INDEX) : undefined,
          subtitleStreamIndex:
            subtitleStreams.length > 0
              ? (selectedSubtitleIndex ?? TRACK_OFF_INDEX)
              : undefined,
        };
      }

      const savedEp = loadSavedTrackPreference(
        activeServer?.id,
        ep.id,
        settings.library.itemPreferences,
      );
      const savedSeries = loadSavedTrackPreference(
        activeServer?.id,
        seriesId,
        settings.library.itemPreferences,
      );
      const resolved = resolveInitialTrackSelection(
        ep,
        savedEp ?? {
          audioStreamIndex: savedSeries?.audioStreamIndex,
          subtitleStreamIndex: savedSeries?.subtitleStreamIndex,
        },
        settings.player.preferredAudioLang,
        settings.player.preferredSubLang,
      );

      return {
        mediaSourceId: resolved.mediaSourceId,
        durationTicks: resolved.mediaSource?.runTimeTicks ?? ep.runTimeTicks,
        audioStreamIndex:
          resolved.audioStreams.length > 0
            ? (resolved.audioStreamIndex ?? TRACK_OFF_INDEX)
            : undefined,
        subtitleStreamIndex:
          resolved.subtitleStreams.length > 0
            ? (resolved.subtitleStreamIndex ?? TRACK_OFF_INDEX)
            : undefined,
      };
    },
    [
      selectedEpisode?.id,
      activeMediaSource,
      audioStreams.length,
      subtitleStreams.length,
      selectedAudioIndex,
      selectedSubtitleIndex,
      activeServer?.id,
      seriesId,
      settings.library.itemPreferences,
      settings.player.preferredAudioLang,
      settings.player.preferredSubLang,
    ],
  );

  /**
   * Launches playback for `targetEp` and pre-mounts up to `settings.player.seriesLoadCount`
   * episodes from the current season into `playlistQueue` (`MpvPlayRequest`).
   */
  const launchEpisodePlayback = useCallback(
    async (
      targetEp: EmbyItem | undefined,
      options?: { fromStart?: boolean },
    ) => {
      if (!series || !targetEp || launchingPlayback) return;

      if (targetEp.id !== selectedEpisodeId) {
        setSelectedEpisodeId(targetEp.id);
        applyTracksForEpisode(targetEp);
      }

      setLaunchingPlayback(true);
      setPlaybackError(null);

      try {
        let epWithStreams = targetEp;
        if ((epWithStreams.mediaSources?.length ?? 0) === 0) {
          epWithStreams = await embyApi.getItemDetail(targetEp.id);
          setAllEpisodes((prev) =>
            prev.map((ep) => (ep.id === epWithStreams.id ? epWithStreams : ep)),
          );
        }

        const primaryTracks = resolveTracksForQueuedEpisode(epWithStreams);
        const epSeasonId =
          epWithStreams.seasonId ?? epWithStreams.parentId ?? selectedSeasonId;
        const seasonObj = seasons.find((s) => s.id === epSeasonId);
        const fallbackSeasonNum = seasonObj?.indexNumber ?? 1;

        const peersInSeason = allEpisodes.filter(
          (e) =>
            (e.seasonId && e.seasonId === epSeasonId) ||
            (e.parentId && e.parentId === epSeasonId) ||
            (typeof epWithStreams.parentIndexNumber === "number" &&
              e.parentIndexNumber === epWithStreams.parentIndexNumber),
        );

        const idxInSeason = peersInSeason.findIndex((e) => e.id === epWithStreams.id);
        const nextEp = idxInSeason >= 0 ? peersInSeason[idxInSeason + 1] : undefined;

        const maxLoadCount = Math.max(1, Math.round(settings.player.seriesLoadCount || 5));
        const batchEpisodes =
          idxInSeason >= 0
            ? [
                epWithStreams,
                ...peersInSeason.slice(idxInSeason + 1, idxInSeason + maxLoadCount),
              ]
            : [epWithStreams];

        const sharedLogoUrl =
          resolveLogoUrl(activeServer, series) ??
          resolveLogoUrl(activeServer, epWithStreams);

        const sharedBackdropUrl =
          resolveBackdropUrl(activeServer, series) ??
          resolveBackdropUrl(activeServer, epWithStreams);

        const startTicks = options?.fromStart
          ? 0
          : (epWithStreams.userData?.playbackPositionTicks ?? 0);

        const cleanSeriesTitle = cleanMediaTitleForMatch(series.name);
        const baseOrdinal = idxInSeason >= 0 ? idxInSeason + 1 : 1;

        const playlistQueue: MpvPlaylistEntry[] = batchEpisodes.map((queuedEp, batchIdx) => {
          const epSubTitle = formatEpisodePlaySubTitle(
            queuedEp,
            fallbackSeasonNum,
            baseOrdinal + batchIdx,
          );
          const tracks =
            batchIdx === 0 ? primaryTracks : resolveTracksForQueuedEpisode(queuedEp);

          return {
            itemId: queuedEp.id,
            mediaSourceId: tracks.mediaSourceId,
            title: cleanSeriesTitle,
            subTitle: epSubTitle,
            year: queuedEp.productionYear ?? series.productionYear,
            logoUrl: sharedLogoUrl,
            startPositionTicks: batchIdx === 0 ? startTicks : 0,
            durationTicks: tracks.durationTicks,
            audioStreamIndex: tracks.audioStreamIndex,
            subtitleStreamIndex: tracks.subtitleStreamIndex,
          };
        });

        activeQueueBatchRef.current = {
          queuedIds: new Set(batchEpisodes.map((e) => e.id)),
          lastBatchItemId: batchEpisodes[batchEpisodes.length - 1]?.id,
          queueLength: playlistQueue.length,
        };

        const subTitle = formatEpisodePlaySubTitle(
          epWithStreams,
          fallbackSeasonNum,
          baseOrdinal,
        );

        const request: MpvPlayRequest = {
          itemId: epWithStreams.id,
          mediaSourceId: primaryTracks.mediaSourceId,
          title: cleanSeriesTitle,
          subTitle,
          year: epWithStreams.productionYear ?? series.productionYear,
          logoUrl: sharedLogoUrl,
          backdropUrl: sharedBackdropUrl,
          startPositionTicks: startTicks,
          durationTicks: primaryTracks.durationTicks,
          audioStreamIndex: primaryTracks.audioStreamIndex,
          subtitleStreamIndex: primaryTracks.subtitleStreamIndex,
          seriesId: series.id,
          seasonId: epSeasonId,
          nextEpisodeItemId: nextEp?.id,
          playlistQueue,
          initialPlaylistIndex: 0,
        };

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
    },
    [
      series,
      launchingPlayback,
      selectedEpisodeId,
      applyTracksForEpisode,
      resolveTracksForQueuedEpisode,
      selectedSeasonId,
      seasons,
      allEpisodes,
      settings.player.seriesLoadCount,
      activeServer,
      setActivePlayerSession,
    ],
  );

  // Keep a stable ref to latest callbacks/data for Tauri event listeners
  const latestStateRef = useRef({
    allEpisodes,
    launchEpisodePlayback,
    fetchSeriesAll,
    applyTracksForEpisode,
  });
  latestStateRef.current = {
    allEpisodes,
    launchEpisodePlayback,
    fetchSeriesAll,
    applyTracksForEpisode,
  };

  // Check if mpv is already playing an episode of this series on mount
  useEffect(() => {
    let cancelled = false;
    void mpvApi
      .getState()
      .then((st) => {
        if (!cancelled && st) {
          const belongs = latestStateRef.current.allEpisodes.some(
            (ep) => ep.id === st.itemId,
          );
          if (belongs) {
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
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [allEpisodes.length]);

  // Subscribe to `mpv://episode-changed`, `mpv://episode-ended`, and `mpv://error`
  useEffect(() => {
    let refreshTimer: number | undefined;
    let unlistenChanged: (() => void) | undefined;
    let unlistenEnded: (() => void) | undefined;
    let unlistenError: (() => void) | undefined;
    let disposed = false;

    void mpvApi
      .onEpisodeChanged((changed) => {
        if (disposed) return;
        const {
          allEpisodes: epsSnapshot,
          fetchSeriesAll: refreshFn,
          applyTracksForEpisode: syncTracksFn,
        } = latestStateRef.current;

        const targetEp = epsSnapshot.find((ep) => ep.id === changed.itemId);
        const activeSess = localSessionRef.current;
        if (!targetEp && !(activeSess && activeSess.sessionId === changed.sessionId)) {
          return;
        }

        // Update floating banner session metadata live
        setLocalSession((prev) => ({
          sessionId: changed.sessionId,
          playerMode: "embedded_osd",
          ipcPipeName: prev?.ipcPipeName ?? "",
          portableConfigDir: prev?.portableConfigDir ?? "",
          mpvExecutable: prev?.mpvExecutable ?? "",
          itemId: changed.itemId,
          mediaSourceId: changed.mediaSourceId,
          playSessionId: changed.playSessionId,
          title: changed.title,
          subTitle: changed.subTitle,
          year: changed.year,
          logoUrl: changed.logoUrl ?? prev?.logoUrl,
        }));

        // Highlight the newly active episode on SeriesDetailPage
        if (targetEp) {
          setSelectedEpisodeId(targetEp.id);
          if (targetEp.seasonId) {
            setSelectedSeasonId(targetEp.seasonId);
          }
          syncTracksFn(targetEp);
        }

        // Refresh episode watched checkmarks & resume bars from Emby
        void refreshFn({ silent: true, keepCurrentSelection: true });
        if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
          void refreshFn({ silent: true, keepCurrentSelection: true });
        }, 700);
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenChanged = fn;
      })
      .catch(() => undefined);

    void mpvApi
      .onEpisodeEnded((ended) => {
        if (disposed) return;
        const {
          allEpisodes: epsSnapshot,
          launchEpisodePlayback: playFn,
          fetchSeriesAll: refreshFn,
        } = latestStateRef.current;

        const matchedIdx = epsSnapshot.findIndex((ep) => ep.id === ended.itemId);
        const activeSess = localSessionRef.current;
        const isRelevant =
          matchedIdx >= 0 ||
          Boolean(ended.nextEpisodeItemId) ||
          Boolean(activeSess && activeSess.sessionId === ended.sessionId);

        if (!isRelevant) return;

        // Refresh updated PositionTicks & Played checkmarks live
        void refreshFn({ silent: true, keepCurrentSelection: true });
        if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
          void refreshFn({ silent: true, keepCurrentSelection: true });
        }, 700);

        // Only trigger frontend auto-next when NOT already mid-batch in a multi-item `playlistQueue`
        // (or when the final episode of the pre-mounted batch just completed on `eof` and more episodes remain!)
        if (ended.reason === "eof") {
          const batchMeta = activeQueueBatchRef.current;
          const isPlaylistHandledMidBatch =
            batchMeta.queueLength > 1 &&
            batchMeta.queuedIds.has(ended.itemId) &&
            ended.itemId !== batchMeta.lastBatchItemId;

          if (!isPlaylistHandledMidBatch) {
            const endedEp = matchedIdx >= 0 ? epsSnapshot[matchedIdx] : undefined;
            let nextEp: EmbyItem | undefined;

            if (endedEp) {
              const seasonPeers = epsSnapshot.filter(
                (e) =>
                  (endedEp.seasonId && e.seasonId === endedEp.seasonId) ||
                  (endedEp.parentId && e.parentId === endedEp.parentId) ||
                  (typeof endedEp.parentIndexNumber === "number" &&
                    e.parentIndexNumber === endedEp.parentIndexNumber),
              );
              const posInSeason = seasonPeers.findIndex((e) => e.id === endedEp.id);
              if (posInSeason >= 0 && posInSeason + 1 < seasonPeers.length) {
                nextEp = seasonPeers[posInSeason + 1];
              }
            } else if (ended.nextEpisodeItemId) {
              nextEp = epsSnapshot.find((e) => e.id === ended.nextEpisodeItemId);
            }

            if (nextEp) {
              setSelectedEpisodeId(nextEp.id);
              if (nextEp.seasonId) setSelectedSeasonId(nextEp.seasonId);
              void playFn(nextEp, { fromStart: true });
              return;
            }
          }
        }

        activeQueueBatchRef.current = {
          queuedIds: new Set<string>(),
          lastBatchItemId: undefined,
          queueLength: 0,
        };
        setLocalSession(null);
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
      unlistenChanged?.();
      unlistenEnded?.();
      unlistenError?.();
    };
  }, []);

  const handleTogglePlayed = async () => {
    if (!series || togglingPlayed) return;
    const target = selectedEpisode ?? series;
    const prevPlayed = Boolean(target.userData?.played);
    const nextPlayed = !prevPlayed;

    setTogglingPlayed(true);
    if (selectedEpisode) {
      setAllEpisodes((prev) =>
        prev.map((ep) =>
          ep.id === selectedEpisode.id
            ? {
                ...ep,
                userData: {
                  ...ep.userData,
                  played: nextPlayed,
                  playbackPositionTicks: nextPlayed ? 0 : ep.userData.playbackPositionTicks,
                },
              }
            : ep,
        ),
      );
    }

    try {
      const updatedUserData = await embyApi.togglePlayed(target.id, nextPlayed);
      if (selectedEpisode && target.id === selectedEpisode.id) {
        setAllEpisodes((prev) =>
          prev.map((ep) =>
            ep.id === selectedEpisode.id ? { ...ep, userData: updatedUserData } : ep,
          ),
        );
      } else {
        setSeries((prev) => (prev ? { ...prev, userData: updatedUserData } : prev));
      }
    } catch {
      void fetchSeriesAll({ silent: true, keepCurrentSelection: true });
    } finally {
      setTogglingPlayed(false);
    }
  };

  const handleToggleFavorite = async () => {
    if (!series || togglingFavorite) return;
    const prevUserData = series.userData;
    const nextFav = !prevUserData.isFavorite;

    setTogglingFavorite(true);
    setSeries((prev) =>
      prev ? { ...prev, userData: { ...prev.userData, isFavorite: nextFav } } : prev,
    );

    try {
      const updated = await embyApi.toggleFavorite(series.id, nextFav);
      setSeries((prev) => (prev ? { ...prev, userData: updated } : prev));
    } catch {
      setSeries((prev) => (prev ? { ...prev, userData: prevUserData } : prev));
    } finally {
      setTogglingFavorite(false);
    }
  };

  const handleStopPlayback = async () => {
    if (stoppingPlayback) return;
    setStoppingPlayback(true);
    try {
      await mpvApi.stop();
      activeQueueBatchRef.current = {
        queuedIds: new Set<string>(),
        lastBatchItemId: undefined,
        queueLength: 0,
      };
      setLocalSession(null);
      void fetchSeriesAll({ silent: true, keepCurrentSelection: true });
    } catch {
      // Ignore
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
            <div className="h-5 w-80 animate-pulse rounded-md bg-white/[0.06]" />
            <div className="h-4 w-56 animate-pulse rounded-md bg-white/[0.05]" />
            <div className="grid max-w-[500px] grid-cols-2 gap-[14px] pt-1">
              <div className="h-[36px] animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-[36px] animate-pulse rounded-full bg-white/[0.06]" />
            </div>
            <div className="h-16 max-w-[820px] animate-pulse rounded-xl bg-white/[0.04]" />
          </div>
        </div>

        <div className="mt-9 flex gap-[14px] overflow-hidden">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-[115px] w-[204px] shrink-0 animate-pulse rounded-[10px] bg-white/[0.05]"
            />
          ))}
        </div>
      </div>
    );
  }

  if (loadError || !series) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FF5A5F]/15 text-[#FF5A5F]">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-[18px] font-bold text-[#F5F7FA]">无法加载剧集详情</h2>
        <p className="mt-2 max-w-md text-[13px] text-white/60">
          {loadError ?? "未找到对应的剧集条目，请检查 Emby 服务器连接状态。"}
        </p>
        <button
          type="button"
          onClick={() => void fetchSeriesAll()}
          className="mt-5 inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.08] px-[26px] text-[13px] font-medium text-[#F5F7FA] transition hover:bg-white/[0.14]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重试
        </button>
      </div>
    );
  }

  const seriesBackdropUrl = resolveBackdropUrl(activeServer, series, 1920);
  const episodeBackdropUrl = selectedEpisode
    ? resolveBackdropUrl(activeServer, selectedEpisode, 1920)
    : undefined;
  const heroBackdropUrl =
    settings.library.episodeBackdrop === "episodeFirst"
      ? (episodeBackdropUrl ?? seriesBackdropUrl)
      : (seriesBackdropUrl ?? episodeBackdropUrl);

  const logoUrl =
    resolveLogoUrl(activeServer, series, 640) ??
    (selectedEpisode ? resolveLogoUrl(activeServer, selectedEpisode, 640) : undefined);

  const activeSeasonObj = seasons.find((s) => s.id === selectedSeasonId);
  const episodeTag = formatEpisodeCode(selectedEpisode, activeSeasonObj?.indexNumber);

  const seasonCount =
    seasons.filter((s) => (s.indexNumber ?? 1) > 0).length ||
    seasons.length ||
    series.childCount ||
    0;
  const seasonCountText = seasonCount > 0 ? `共${seasonCount}季` : undefined;

  const epRuntimeTicks =
    activeMediaSource?.runTimeTicks ??
    selectedEpisode?.runTimeTicks ??
    series.runTimeTicks;
  const runtimeText = formatChineseRuntime(epRuntimeTicks);
  const yearRangeText = formatSeriesYearRange(series);

  const techSummary = selectedEpisode
    ? formatMediaTechSummary(selectedEpisode, activeMediaSource)
    : formatMediaTechSummary(series, undefined);

  const castPeople =
    (series.people?.length ?? 0) > 0
      ? series.people
      : (selectedEpisode?.people ?? []);

  return (
    <div className="relative min-h-full bg-[#0B1118] text-[#F5F7FA]">
      <DetailHeroSection
        title={series.name}
        backdropUrl={heroBackdropUrl}
        logoUrl={logoUrl}
        detailTitleStyle={settings.library.detailTitleStyle}
        communityRating={series.communityRating}
        officialRating={series.officialRating}
        dateOrYearText={yearRangeText}
        seasonCountText={seasonCountText}
        runtimeText={runtimeText}
        genres={series.genres ?? []}
        onGenreClick={(genre) => pushRoute({ kind: "search", initialKeyword: genre })}
        techSummary={techSummary}
        mediaSources={selectedEpisode?.mediaSources ?? []}
        selectedMediaSourceId={selectedMediaSourceId}
        onSelectMediaSource={handleSelectMediaSource}
        audioStreams={audioStreams}
        selectedAudioIndex={selectedAudioIndex}
        onSelectAudio={handleSelectAudio}
        subtitleStreams={subtitleStreams}
        selectedSubtitleIndex={selectedSubtitleIndex}
        onSelectSubtitle={handleSelectSubtitle}
        overview={series.overview || selectedEpisode?.overview}
        played={Boolean((selectedEpisode ?? series).userData?.played)}
        isFavorite={Boolean(series.userData?.isFavorite)}
        togglingPlayed={togglingPlayed}
        togglingFavorite={togglingFavorite}
        onTogglePlayed={() => void handleTogglePlayed()}
        onToggleFavorite={() => void handleToggleFavorite()}
        onRefresh={() => void fetchSeriesAll({ keepCurrentSelection: false })}
        positionTicks={selectedEpisode?.userData?.playbackPositionTicks ?? 0}
        runTimeTicks={epRuntimeTicks}
        episodeTag={episodeTag}
        launchingPlayback={launchingPlayback}
        onPlayResume={() => void launchEpisodePlayback(selectedEpisode, { fromStart: false })}
        onPlayFromStart={() => void launchEpisodePlayback(selectedEpisode, { fromStart: true })}
      />

      <SeriesEpisodeSection
        seasons={seasons}
        selectedSeasonId={selectedSeasonId}
        onSelectSeason={handleSelectSeason}
        episodes={seasonEpisodes}
        selectedEpisodeId={selectedEpisode?.id ?? ""}
        onSelectEpisode={handleSelectEpisode}
        onPlayEpisode={(ep) => void launchEpisodePlayback(ep, { fromStart: false })}
        server={activeServer}
        fallbackBackdropUrl={seriesBackdropUrl}
      />

      <CastSection people={castPeople} server={activeServer} />

      <MediaInfoSection
        metadataItem={series}
        mediaItem={selectedEpisode ?? series}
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
