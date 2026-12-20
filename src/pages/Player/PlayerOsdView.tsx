import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  FastForward,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { danmakuApi, embyApi, mpvApi } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import { cn, formatClockDuration } from "@/lib/format";
import type {
  Anime4kPreset,
  DanmakuComment,
  DanmakuLoadResult,
  DanmakuMatchCandidate,
  DanmakuSettings,
  MediaSegment,
  MpvErrorPayload,
  MpvPlayerState,
  MpvSessionInfo,
  MpvStatsSnapshot,
  MpvTrackItem,
  SubtitleRuntimeOverrides,
  TrackSelection,
  VideoZoomMode,
} from "@/types";
import { matchesShortcutEvent } from "@/pages/Settings/ShortcutControls";
import { PlayerScrubber } from "./PlayerScrubber";
import {
  formatAnime4kFullName,
  PlayerSettingsPopup,
  PlayerSpeedPopup,
  PlayerTrackPopup,
  SPEED_OPTIONS,
  type OpenPlayerPopup,
} from "./PlayerMenus";
import {
  PlayerSubtitleModal,
  type SubtitleRuntimeState,
} from "./PlayerSubtitleModal";
import { PlayerDanmakuCanvas } from "./PlayerDanmakuCanvas";
import { PlayerDanmakuModal } from "./PlayerDanmakuModal";
import {
  getDanmakuVideoMemory,
  mergeDanmakuPools,
  processDanmakuComments,
  saveDanmakuVideoMemory,
} from "@/lib/danmakuFilter";
import { PlayerStatsOverlay } from "./PlayerStatsOverlay";
import {
  extractSegmentsFromMpvChapters,
  findActiveMediaSegment,
  formatSegmentSourceLabel,
  mergeMediaSegments,
} from "@/lib/mediaSegments";

export interface PlayerOsdViewProps {
  session?: MpvSessionInfo | null;
  onExit?: () => void;
}

const isDedicatedOverlayWindow = (): boolean => {
  if (typeof window === "undefined") return false;
  const winParam = new URLSearchParams(window.location.search).get("window");
  return Boolean(winParam && winParam.startsWith("player"));
};

function formatRealtimeThroughput(
  videoBitrateBps?: number,
  audioBitrateBps?: number,
): string {
  const totalBps = Math.max(0, (videoBitrateBps ?? 0) + (audioBitrateBps ?? 0));
  if (totalBps <= 0) return "";
  const bytesPerSec = totalBps / 8;
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(0.1, bytesPerSec / 1024).toFixed(1)} KB/s`;
}

function formatCompactCount(count: number): string {
  if (count >= 10000) return `${(count / 10000).toFixed(1)}w`;
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`;
  return String(count);
}

function parseSeasonEpisodeFromSubTitle(subTitle?: string): {
  seasonNumber?: number;
  episodeNumber?: number;
} {
  if (!subTitle) return {};
  const match = subTitle.match(/S(\d+)\s*E(\d+)/i);
  if (!match) return {};
  return {
    seasonNumber: Number(match[1]),
    episodeNumber: Number(match[2]),
  };
}

/** Custom crisp icons matching `55_player_fullscreen.png` bottom-right bar */
const EighthNoteIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6Z" />
  </svg>
);

const PrimaryCcIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1Zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1Z" />
  </svg>
);

const SecondarySubIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-9 6H6v2h4v-2Zm8 0h-6v2h6v-2Zm-4 4H6v2h8v-2Zm4 0h-2v2h2v-2Z" />
  </svg>
);

const DanmakuTransportControl: React.FC<{
  enabled: boolean;
  loading: boolean;
  count: number;
}> = ({ enabled, loading, count }) => (
  <span className="inline-flex items-center gap-1">
    <span
      className={cn(
        "relative inline-flex h-[20px] w-[22px] items-center justify-center rounded-[5px] text-[11px] font-extrabold leading-none transition",
        enabled
          ? "bg-[#F5F7FA] text-[#0E1318]"
          : "border border-white/50 text-white/55",
      )}
    >
      弹
      {!enabled && (
        <span className="pointer-events-none absolute h-[1.5px] w-[22px] -rotate-45 bg-white/80" />
      )}
      {enabled && loading && (
        <span className="pointer-events-none absolute -top-1 -right-1 grid h-3 w-3 place-items-center rounded-full bg-[#12161C] ring-1 ring-white/30">
          <Loader2 className="h-2 w-2 animate-spin text-white" />
        </span>
      )}
    </span>
    {enabled && count > 0 && !loading && (
      <span className="text-[11px] font-semibold text-white/85 tabular-nums">
        {formatCompactCount(count)}
      </span>
    )}
  </span>
);

const FullscreenCornersIcon: React.FC<{
  isFullscreen: boolean;
  className?: string;
}> = ({ isFullscreen, className }) =>
  isFullscreen ? (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5" />
    </svg>
  );

/**
 * Built-in Custom Dark OSD Player (`55_player_fullscreen.png` – `62_player_stats.png`)
 *
 * CRITICAL Transparency Rule:
 * In the Win32 Owned Overlay Pair (`?window=player`), `mpv.exe` renders hardware-decoded
 * video BEHIND this transparent WebView2 window. The root, video hit-area, and Danmaku
 * `<canvas>` remain strictly `bg-transparent`, with subtle vignette gradients rendered
 * ONLY while controls are visible.
 */
export const PlayerOsdView: React.FC<PlayerOsdViewProps> = ({
  session,
  onExit,
}) => {
  const { settings, updateSettings, openSettings } = useAppStore();

  const [liveSession, setLiveSession] = useState<MpvSessionInfo | null>(
    session ?? null,
  );
  const [playerState, setPlayerState] = useState<MpvPlayerState | null>(null);
  const [tracks, setTracks] = useState<MpvTrackItem[]>([]);
  const [stats, setStats] = useState<MpvStatsSnapshot | null>(null);
  const [errorInfo, setErrorInfo] = useState<MpvErrorPayload | null>(null);

  // Optimistic / immediate interactive states
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [volume, setVolume] = useState(100);
  const volumeMax = Math.max(
    100,
    Math.min(200, Math.round(settings.player.volumeMax ?? 150)),
  );
  const volumeMaxRef = useRef(volumeMax);
  useEffect(() => {
    volumeMaxRef.current = volumeMax;
    setVolume((prev) => (prev > volumeMax ? volumeMax : prev));
  }, [volumeMax]);
  const [speed, setSpeed] = useState(1.0);
  const [zoomMode, setZoomMode] = useState<VideoZoomMode>(
    settings.player.defaultZoomMode,
  );
  const [shaderPreset, setShaderPreset] = useState<Anime4kPreset>(
    settings.player.defaultShaderPreset,
  );

  // Danmaku live state & diagnostics
  const [danmakuComments, setDanmakuComments] = useState<DanmakuComment[]>([]);
  const [isDanmakuLoading, setIsDanmakuLoading] = useState(false);
  const [danmakuError, setDanmakuError] = useState<string | null>(null);
  const [danmakuMatchedInfo, setDanmakuMatchedInfo] = useState<{
    matched: boolean;
    animeTitle: string | null;
    episodeTitle: string | null;
    count: number;
    sourceLabel?: string;
    statusMessage?: string | null;
  }>({
    matched: false,
    animeTitle: null,
    episodeTitle: null,
    count: 0,
    statusMessage: null,
  });
  const [danmakuCandidates, setDanmakuCandidates] = useState<
    DanmakuMatchCandidate[]
  >([]);

  // OSD visibility, popups, modals, and HUD feedback
  const [mouseIdleHidden, setMouseIdleHidden] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [openPopup, setOpenPopup] = useState<OpenPlayerPopup>(null);
  const [isSubtitleModalOpen, setIsSubtitleModalOpen] = useState(false);
  const [isDanmakuModalOpen, setIsDanmakuModalOpen] = useState(false);
  const [statsEnabled, setStatsEnabled] = useState(false);
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const [isLongPressBoosting, setIsLongPressBoosting] = useState(false);
  const [hudToast, setHudToast] = useState<string | null>(null);

  // Media segments (Skip Intro / Outro / Recap / Preview)
  const [backendSegments, setBackendSegments] = useState<MediaSegment[]>([]);
  const [dismissedSegmentKeys, setDismissedSegmentKeys] = useState<
    Record<string, boolean>
  >({});
  const autoSkippedSegmentKeysRef = useRef<Set<string>>(new Set());

  const [subtitleRuntime, setSubtitleRuntime] = useState<SubtitleRuntimeState>(
    () => ({
      fontFamily: settings.subtitle.fontFamily || "Microsoft YaHei UI",
      delaySeconds: 0,
      secondaryDelaySeconds: 0,
      fontSize: settings.subtitle.fontSize ?? 55,
      position: settings.subtitle.position ?? 100,
      secondaryPosition: settings.subtitle.secondaryPosition ?? 0,
      outlineSize: settings.subtitle.outlineSize ?? 3,
      scale: settings.subtitle.scale ?? 1.0,
      assOverrideStrip: true,
    }),
  );

  const idleTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const singleClickTimerRef = useRef<number | null>(null);
  const boostHoldTimerRef = useRef<number | null>(null);
  const boostHoldActiveRef = useRef<boolean>(false);
  const preBoostSpeedRef = useRef<number>(1.0);
  const lastMatchedItemIdRef = useRef<string>("");
  const osdRootRef = useRef<HTMLDivElement | null>(null);

  /**
   * Focuses WebView2 + the `tabIndex={-1}` player root container while blurring any
   * focused `<button>` so `Space` / `Enter` / arrows work immediately on launch without
   * clicking the video first and never accidentally trigger "退出播放" or "静音".
   */
  const focusPlayerSurface = useCallback(
    (options?: { requestWindowFocus?: boolean }) => {
      if (typeof window === "undefined" || typeof document === "undefined") {
        return;
      }

      const focusDomRoot = () => {
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          (active.tagName === "INPUT" ||
            active.tagName === "TEXTAREA" ||
            active.tagName === "SELECT" ||
            active.isContentEditable)
        ) {
          return;
        }
        if (active && active !== osdRootRef.current && active !== document.body) {
          active.blur?.();
        }
        window.focus();
        osdRootRef.current?.focus({ preventScroll: true });
      };

      focusDomRoot();

      if (options?.requestWindowFocus && isDedicatedOverlayWindow()) {
        if (document.visibilityState === "hidden") return;
        void mpvApi
          .focusOsd()
          .catch(() => getCurrentWindow().setFocus().catch(() => undefined))
          .then(() => getCurrentWebview().setFocus().catch(() => undefined))
          .finally(focusDomRoot);
      }
    },
    [],
  );

  useEffect(() => {
    if (session) {
      setLiveSession(session);
      setLogoLoadFailed(false);
    }
  }, [session]);

  // Sync persisted default zoom & Anime4K preset before live `mpv://state-changed` arrives
  useEffect(() => {
    if (!playerState) {
      setZoomMode(settings.player.defaultZoomMode);
      setShaderPreset(settings.player.defaultShaderPreset);
    }
  }, [
    playerState,
    settings.player.defaultShaderPreset,
    settings.player.defaultZoomMode,
  ]);

  // Ensure transparent HTML root & claim initial keyboard focus on mount
  useEffect(() => {
    focusPlayerSurface({ requestWindowFocus: true });
    const onWinFocus = () => {
      focusPlayerSurface({ requestWindowFocus: false });
    };
    window.addEventListener("focus", onWinFocus);

    if (isDedicatedOverlayWindow()) {
      document.documentElement.classList.add("player-osd-transparent");
      return () => {
        window.removeEventListener("focus", onWinFocus);
        document.documentElement.classList.remove("player-osd-transparent");
      };
    }
    return () => {
      window.removeEventListener("focus", onWinFocus);
    };
  }, [focusPlayerSurface]);

  const showTransientHud = useCallback((text: string, durationMs = 1500) => {
    setHudToast(text);
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current);
    }
    hudTimerRef.current = window.setTimeout(() => {
      setHudToast(null);
    }, durationMs);
  }, []);

  const applyDanmakuResult = useCallback((res: DanmakuLoadResult) => {
    const sorted = [...(res.comments ?? [])].sort(
      (a, b) => a.timeSeconds - b.timeSeconds,
    );
    setDanmakuComments(sorted);
    setDanmakuCandidates(res.candidates ?? []);
    const sourceLabel =
      res.source === "local_xml"
        ? "本地 XML 弹幕"
        : res.source === "bilibili"
          ? "B站在线弹幕"
          : res.source === "dandanplay"
            ? "弹弹Play弹幕"
            : undefined;
    setDanmakuMatchedInfo({
      matched: res.matched,
      animeTitle: res.animeTitle,
      episodeTitle: res.episodeTitle,
      count: sorted.length,
      sourceLabel,
      statusMessage: res.statusMessage ?? null,
    });
  }, []);

  const triggerDanmakuAutoMatch = useCallback(
    async (opts: {
      itemId: string;
      title: string;
      subTitle?: string;
      durationSeconds?: number;
    }) => {
      if (!opts.itemId || !opts.title) return;
      lastMatchedItemIdRef.current = opts.itemId;
      setIsDanmakuLoading(true);
      setDanmakuError(null);
      setDanmakuComments([]);
      setDanmakuCandidates([]);
      setDanmakuMatchedInfo({
        matched: false,
        animeTitle: null,
        episodeTitle: null,
        count: 0,
        statusMessage: null,
      });

      const memory = getDanmakuVideoMemory(opts.itemId);
      if (
        memory &&
        typeof memory.delaySeconds === "number" &&
        memory.delaySeconds !== settings.danmaku.delaySeconds
      ) {
        handlePatchDanmakuSettings({ delaySeconds: memory.delaySeconds });
      }

      if (memory?.episodeId) {
        try {
          const remembered = await danmakuApi.loadEpisode({
            episodeId: memory.episodeId,
            animeTitle: memory.animeTitle ?? undefined,
            episodeTitle: memory.episodeTitle ?? undefined,
          });
          if (lastMatchedItemIdRef.current !== opts.itemId) return;
          if (remembered.comments.length > 0) {
            applyDanmakuResult(remembered);
            setDanmakuError(null);
            const epLabel = [remembered.animeTitle, remembered.episodeTitle]
              .filter(Boolean)
              .join(" ");
            showTransientHud(
              `已恢复记忆弹幕：${epLabel || opts.title} (${remembered.comments.length} 条)`,
              2200,
            );
            setIsDanmakuLoading(false);
            return;
          }
        } catch {
          // Fall back to autoMatch if remembered episode fails
        }
      }

      const { seasonNumber, episodeNumber } = parseSeasonEpisodeFromSubTitle(
        opts.subTitle,
      );
      const fileLabel = opts.subTitle
        ? `${opts.title} ${opts.subTitle}`
        : opts.title;

      try {
        const res = await danmakuApi.autoMatch({
          fileName: fileLabel,
          title: opts.title,
          seriesName: opts.title,
          seasonNumber,
          episodeNumber,
          durationSeconds:
            opts.durationSeconds && opts.durationSeconds > 0
              ? opts.durationSeconds
              : undefined,
          generateAssForMpv: false,
        });
        if (lastMatchedItemIdRef.current !== opts.itemId) return;
        applyDanmakuResult(res);

        if (res.comments.length > 0) {
          setDanmakuError(null);
          const epLabel = [res.animeTitle, res.episodeTitle]
            .filter(Boolean)
            .join(" ");
          showTransientHud(
            `已加载弹幕：${epLabel || opts.title} (${res.comments.length} 条)`,
            2200,
          );
        } else {
          const fallbackMsg =
            res.statusMessage ||
            "未自动匹配到弹幕，点「设置 → 弹幕设置」可手动搜索或导入 XML";
          setDanmakuError(fallbackMsg);
          showTransientHud(fallbackMsg, 2800);
        }
      } catch (err: unknown) {
        if (lastMatchedItemIdRef.current !== opts.itemId) return;
        const rawMsg =
          typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : "网络或接口异常";
        const friendly = `弹幕匹配失败：${rawMsg}（点「设置 → 弹幕设置」可手动搜索或导入 XML）`;
        setDanmakuError(friendly);
        showTransientHud(friendly, 2800);
      } finally {
        if (lastMatchedItemIdRef.current === opts.itemId) {
          setIsDanmakuLoading(false);
        }
      }
    },
    [applyDanmakuResult, showTransientHud],
  );

  // Auto-match danmaku when active item starts or when danmaku is toggled ON
  const activeSessionId =
    playerState?.sessionId || liveSession?.sessionId || "";
  const activeItemId = playerState?.itemId || liveSession?.itemId || "";
  const activeMediaSourceId =
    liveSession?.mediaSourceId || stats?.mediaSourceId;
  const activeTitle = playerState?.title || liveSession?.title || "";
  const activeSubTitle = playerState?.subTitle || liveSession?.subTitle;

  // Re-focus player surface whenever a new session or media item becomes active
  useEffect(() => {
    if (!activeSessionId && !activeItemId) return;
    focusPlayerSurface({ requestWindowFocus: true });
  }, [activeItemId, activeSessionId, focusPlayerSurface]);

  // Restore DOM focus to player root whenever popups/modals close
  useEffect(() => {
    if (!isDanmakuModalOpen && !isSubtitleModalOpen && openPopup === null) {
      focusPlayerSurface({ requestWindowFocus: false });
    }
  }, [
    focusPlayerSurface,
    isDanmakuModalOpen,
    isSubtitleModalOpen,
    openPopup,
  ]);

  useEffect(() => {
    if (!settings.danmaku.enabled || !activeItemId || !activeTitle) return;
    if (lastMatchedItemIdRef.current === activeItemId) return;
    void triggerDanmakuAutoMatch({
      itemId: activeItemId,
      title: activeTitle,
      subTitle: activeSubTitle,
      durationSeconds: playerState?.durationSeconds,
    });
  }, [
    activeItemId,
    activeSubTitle,
    activeTitle,
    playerState?.durationSeconds,
    settings.danmaku.enabled,
    triggerDanmakuAutoMatch,
  ]);

  // Fetch Intro/Outro/Recap segments from Emby/Jellyfin markers & public DBs whenever active item changes
  const skipIntroMode = settings.player.skipIntroMode ?? "prompt";
  const skipOutroMode = settings.player.skipOutroMode ?? "prompt";
  const skipUseOnlineDb = settings.player.skipUseOnlineDb ?? true;
  const skipFeatureEnabled = skipIntroMode !== "off" || skipOutroMode !== "off";

  useEffect(() => {
    setBackendSegments([]);
    setDismissedSegmentKeys({});
    autoSkippedSegmentKeysRef.current.clear();

    if (!activeItemId || !skipFeatureEnabled) return undefined;

    let cancelled = false;
    void embyApi
      .getMediaSegments({
        itemId: activeItemId,
        durationSeconds:
          (playerState?.durationSeconds ?? 0) > 10
            ? playerState?.durationSeconds
            : undefined,
        useOnlineDb: skipUseOnlineDb,
      })
      .then((res) => {
        if (!cancelled && res && Array.isArray(res.segments)) {
          setBackendSegments(res.segments);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBackendSegments([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeItemId, skipFeatureEnabled, skipUseOnlineDb]);

  const mediaSegments = useMemo(() => {
    const mpvChapterSegs = extractSegmentsFromMpvChapters(
      playerState?.chapters ?? [],
      playerState?.durationSeconds ?? 0,
    );
    return mergeMediaSegments(backendSegments, mpvChapterSegs);
  }, [backendSegments, playerState?.chapters, playerState?.durationSeconds]);

  const activeMediaSegment = useMemo(() => {
    if (!skipFeatureEnabled || !mediaSegments.length) return null;
    const seg = findActiveMediaSegment(
      mediaSegments,
      playerState?.positionSeconds ?? 0,
    );
    if (!seg) return null;
    const mode =
      seg.kind === "outro" || seg.kind === "preview"
        ? skipOutroMode
        : skipIntroMode;
    if (mode === "off") return null;
    return seg;
  }, [
    mediaSegments,
    playerState?.positionSeconds,
    skipFeatureEnabled,
    skipIntroMode,
    skipOutroMode,
  ]);

  const applyPlayerSnapshot = useCallback((snap: MpvPlayerState) => {
    setPlayerState(snap);
    setPaused(snap.paused);
    setMuted(snap.muted);
    setFullscreen(snap.fullscreen);
    setVolume(
      Math.max(0, Math.min(volumeMaxRef.current, Math.round(snap.volume))),
    );
    if (!boostHoldActiveRef.current) {
      setSpeed(snap.speed || 1.0);
    }
    setZoomMode(snap.zoomMode);
    setShaderPreset(snap.shaderPreset);
    if (Array.isArray(snap.tracks)) {
      setTracks(snap.tracks);
    }
  }, []);

  const handleExitPlayer = useCallback(async () => {
    setOpenPopup(null);
    setIsSubtitleModalOpen(false);
    setIsDanmakuModalOpen(false);
    try {
      await mpvApi.stop();
    } catch {
      // ignore if already stopped
    }
    if (onExit) {
      onExit();
    } else if (isDedicatedOverlayWindow()) {
      try {
        await getCurrentWindow().close();
      } catch {
        // ignore if Rust already closed the overlay window
      }
    }
  }, [onExit]);

  // Hydrate initial mpv state and subscribe to all 7 `mpv://*` event channels
  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    void mpvApi
      .getState()
      .then((initial) => {
        if (!disposed && initial) {
          applyPlayerSnapshot(initial);
        }
      })
      .catch(() => undefined);

    const bindListeners = async () => {
      try {
        const u1 = await mpvApi.onSessionStarted((info) => {
          if (disposed) return;
          setLiveSession(info);
          setErrorInfo(null);
          setLogoLoadFailed(false);
          focusPlayerSurface({ requestWindowFocus: true });
        });
        const u2 = await mpvApi.onStateChanged((nextState) => {
          if (disposed) return;
          applyPlayerSnapshot(nextState);
          setErrorInfo(null);
        });
        const u3 = await mpvApi.onTracksChanged((nextTracks) => {
          if (disposed) return;
          setTracks(nextTracks);
        });
        const u4 = await mpvApi.onStatsUpdated((nextStats) => {
          if (disposed) return;
          setStats(nextStats);
        });
        const u5 = await mpvApi.onEpisodeChanged((changed) => {
          if (disposed) return;
          setLiveSession((prev) => ({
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
          setPlayerState((prev) =>
            prev
              ? {
                  ...prev,
                  itemId: changed.itemId,
                  title: changed.title,
                  subTitle: changed.subTitle,
                  year: changed.year,
                  logoUrl: changed.logoUrl ?? prev.logoUrl,
                  playlistPos: changed.playlistPos,
                  playlistCount: changed.playlistCount,
                  positionSeconds: 0,
                }
              : prev,
          );
          setLogoLoadFailed(false);
          if (lastMatchedItemIdRef.current !== changed.itemId) {
            setDanmakuComments([]);
            setDanmakuCandidates([]);
            setDanmakuError(null);
            setDanmakuMatchedInfo({
              matched: false,
              animeTitle: null,
              episodeTitle: null,
              count: 0,
              statusMessage: null,
            });
            lastMatchedItemIdRef.current = "";
          }
          showTransientHud(
            `已切换至：${changed.subTitle || changed.title}`,
            1800,
          );
          focusPlayerSurface({ requestWindowFocus: false });
        });
        const u6 = await mpvApi.onEpisodeEnded((ended) => {
          if (disposed) return;
          if (ended.reason === "eof" && ended.nextEpisodeItemId) {
            showTransientHud("即将播放下一集...");
            if (!isDedicatedOverlayWindow()) {
              void mpvApi
                .play({
                  itemId: ended.nextEpisodeItemId,
                  mediaSourceId: "",
                  title: liveSession?.title ?? "下一集",
                  playerModeOverride: "embedded_osd",
                })
                .catch(() => undefined);
            }
            return;
          }
          if (
            ended.reason === "eof" ||
            ended.reason === "quit" ||
            ended.reason === "stop"
          ) {
            onExit?.();
          }
        });
        const u7 = await mpvApi.onError((err) => {
          if (disposed) return;
          setErrorInfo(err);
          setMouseIdleHidden(false);
        });
        unlisteners.push(u1, u2, u3, u4, u5, u6, u7);
      } catch {
        // Safe fallback when previewing outside Tauri runtime
      }
    };

    void bindListeners();

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        try {
          unlisten();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [applyPlayerSnapshot, liveSession?.title, onExit, showTransientHud]);

  // Poll kernel stats at 1 Hz when `统计信息` (`62`) is toggled ON
  useEffect(() => {
    if (!statsEnabled) return undefined;
    let active = true;

    const fetchOnce = () => {
      void mpvApi
        .getStats()
        .then((snap) => {
          if (active && snap) {
            setStats(snap);
          }
        })
        .catch(() => undefined);
    };

    fetchOnce();
    const intervalId = window.setInterval(fetchOnce, 1000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [statsEnabled]);

  const [isWindowDragging, setIsWindowDragging] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen<boolean>("mpv://drag-state", (e) => {
      setIsWindowDragging(Boolean(e.payload));
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const isMenuOrModalOpen =
    openPopup !== null || isSubtitleModalOpen || isDanmakuModalOpen;
  const isOsdVisible =
    !isWindowDragging &&
    (!mouseIdleHidden ||
      paused ||
      isMenuOrModalOpen ||
      isScrubbing ||
      Boolean(errorInfo));

  const resetIdleTimer = useCallback(() => {
    setMouseIdleHidden(false);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setMouseIdleHidden(true);
    }, 3000);
  }, []);

  useEffect(() => {
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
      if (singleClickTimerRef.current !== null)
        window.clearTimeout(singleClickTimerRef.current);
      if (boostHoldTimerRef.current !== null)
        window.clearTimeout(boostHoldTimerRef.current);
    };
  }, [resetIdleTimer]);

  // Transport Actions
  const handleTogglePause = useCallback(async () => {
    try {
      const next = await mpvApi.togglePause();
      setPaused(next);
    } catch {
      const fallback = !paused;
      setPaused(fallback);
      void mpvApi.setPause(fallback).catch(() => undefined);
    }
    resetIdleTimer();
  }, [paused, resetIdleTimer]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      const nextFs = await mpvApi.toggleFullscreen();
      setFullscreen(nextFs);
    } catch {
      try {
        const win = getCurrentWindow();
        const cur = await win.isFullscreen();
        await win.setFullscreen(!cur);
        setFullscreen(!cur);
      } catch {
        setFullscreen((prev) => !prev);
      }
    }
    focusPlayerSurface({ requestWindowFocus: true });
    resetIdleTimer();
  }, [focusPlayerSurface, resetIdleTimer]);

  const handleSeekAbsolute = useCallback(
    (seconds: number) => {
      const clamped = Math.max(0, seconds);
      setPlayerState((prev) =>
        prev ? { ...prev, positionSeconds: clamped } : prev,
      );
      void mpvApi.seek(clamped, false).catch(() => undefined);
      resetIdleTimer();
    },
    [resetIdleTimer],
  );

  const handleSeekRelative = useCallback(
    (deltaSeconds: number) => {
      void mpvApi.seek(deltaSeconds, true).catch(() => undefined);
      showTransientHud(
        deltaSeconds > 0
          ? `快进 +${Math.abs(deltaSeconds)}s`
          : `快退 -${Math.abs(deltaSeconds)}s`,
      );
      resetIdleTimer();
    },
    [resetIdleTimer, showTransientHud],
  );

  const handlePlaylistPrev = useCallback(() => {
    void mpvApi.command(["playlist-prev", "weak"]).catch(() => undefined);
    resetIdleTimer();
  }, [resetIdleTimer]);

  const handlePlaylistNext = useCallback(() => {
    void mpvApi.command(["playlist-next", "weak"]).catch(() => undefined);
    resetIdleTimer();
  }, [resetIdleTimer]);

  const executeSkipSegment = useCallback(
    (seg: MediaSegment, isAuto: boolean) => {
      const segKey = `${activeItemId}:${seg.kind}:${Math.round(seg.startSeconds)}`;
      setDismissedSegmentKeys((prev) => ({ ...prev, [segKey]: true }));
      autoSkippedSegmentKeysRef.current.add(segKey);

      const safeDur = playerState?.durationSeconds ?? 0;
      const pCount = playerState?.playlistCount ?? 0;
      const pPos = playerState?.playlistPos ?? 0;
      const canJumpNextEp =
        seg.kind === "outro" &&
        pCount > 1 &&
        pPos < pCount - 1 &&
        (safeDur <= 0 || seg.endSeconds >= safeDur - 8);

      const sourceTag = formatSegmentSourceLabel(seg.source);
      if (canJumpNextEp) {
        handlePlaylistNext();
        showTransientHud(
          isAuto
            ? `已自动跳过${seg.label} · 切换下一集 (${sourceTag})`
            : `跳过${seg.label} · 正在切换下一集`,
          2200,
        );
        return;
      }

      const targetSec =
        safeDur > 2
          ? Math.min(seg.endSeconds, Math.max(0, safeDur - 0.5))
          : seg.endSeconds;
      handleSeekAbsolute(targetSec);
      showTransientHud(
        isAuto
          ? `已自动跳过${seg.label} (${sourceTag})`
          : `已跳过${seg.label} → ${formatClockDuration(targetSec, true)}`,
        2000,
      );
    },
    [
      activeItemId,
      handlePlaylistNext,
      handleSeekAbsolute,
      playerState?.durationSeconds,
      playerState?.playlistCount,
      playerState?.playlistPos,
      showTransientHud,
    ],
  );

  // Trigger auto-skip once per segment when mode is `"auto"`
  useEffect(() => {
    if (!activeMediaSegment || !activeItemId || isScrubbing || paused) return;
    const mode =
      activeMediaSegment.kind === "outro" ||
      activeMediaSegment.kind === "preview"
        ? skipOutroMode
        : skipIntroMode;
    if (mode !== "auto") return;

    const segKey = `${activeItemId}:${activeMediaSegment.kind}:${Math.round(activeMediaSegment.startSeconds)}`;
    if (autoSkippedSegmentKeysRef.current.has(segKey)) return;
    executeSkipSegment(activeMediaSegment, true);
  }, [
    activeItemId,
    activeMediaSegment,
    executeSkipSegment,
    isScrubbing,
    paused,
    skipIntroMode,
    skipOutroMode,
  ]);

  const handleVolumeChange = useCallback(
    (nextVol: number, nextMuted?: boolean) => {
      const clamped = Math.max(0, Math.min(volumeMax, Math.round(nextVol)));
      const effectiveMuted = nextMuted ?? (clamped === 0 ? true : false);
      setVolume(clamped);
      setMuted(effectiveMuted);
      void mpvApi.setVolume(clamped, effectiveMuted).catch(() => undefined);
    },
    [volumeMax],
  );

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    const targetVol = !nextMuted && volume === 0 ? 60 : volume;
    setMuted(nextMuted);
    setVolume(targetVol);
    void mpvApi.setVolume(targetVol, nextMuted).catch(() => undefined);
    showTransientHud(
      nextMuted
        ? "已静音"
        : targetVol > 100
          ? `音量 ${targetVol}% (增益)`
          : `音量 ${targetVol}%`,
    );
  }, [muted, showTransientHud, volume]);

  const handlePatchDanmakuSettings = useCallback(
    (patch: Partial<DanmakuSettings>) => {
      if (
        typeof patch.delaySeconds === "number" &&
        activeItemId
      ) {
        saveDanmakuVideoMemory(activeItemId, {
          delaySeconds: patch.delaySeconds,
        });
      }
      void updateSettings({
        ...settings,
        danmaku: {
          ...settings.danmaku,
          ...patch,
        },
      }).catch(() => undefined);
    },
    [activeItemId, settings, updateSettings],
  );

  const danmakuFilterStats = useMemo(
    () => processDanmakuComments(danmakuComments, settings.danmaku),
    [danmakuComments, settings.danmaku],
  );

  const handleToggleDanmaku = useCallback(() => {
    const nextEnabled = !settings.danmaku.enabled;
    handlePatchDanmakuSettings({ enabled: nextEnabled });
    showTransientHud(
      nextEnabled
        ? danmakuComments.length > 0
          ? `弹幕已开启 · 已加载 ${danmakuComments.length} 条`
          : isDanmakuLoading
            ? "弹幕已开启 · 正在自动匹配..."
            : danmakuError || "弹幕已开启"
        : "弹幕已关闭",
      1800,
    );
    resetIdleTimer();
  }, [
    danmakuComments.length,
    danmakuError,
    handlePatchDanmakuSettings,
    isDanmakuLoading,
    resetIdleTimer,
    settings.danmaku.enabled,
    showTransientHud,
  ]);

  const handleInjectTestDanmaku = useCallback(() => {
    const curSec = playerState?.positionSeconds ?? 0;
    const delay = settings.danmaku.delaySeconds || 0;
    const baseT = curSec - delay;

    const samples: DanmakuComment[] = [
      {
        timeSeconds: Math.max(-10, baseT - 1.2),
        mode: "scroll",
        colorHex: "#FFFFFF",
        text: "✨ 弹幕画布渲染正常 · 高清描边实时预览",
      },
      {
        timeSeconds: Math.max(-10, baseT - 0.3),
        mode: "top",
        colorHex: "#FFE14D",
        text: "【顶部弹幕预览】支持 B站免配置自动匹配与本地 XML",
      },
      {
        timeSeconds: Math.max(0, baseT + 0.2),
        mode: "scroll",
        colorHex: "#63D2FF",
        text: "前方高能预警！！60/120Hz 丝滑帧率同步测试",
      },
      {
        timeSeconds: Math.max(0, baseT + 0.55),
        mode: "scroll",
        colorHex: "#FF8EB0",
        text: "Anime4K 实时超分 + 自绘透明弹幕层测试通过！",
      },
      {
        timeSeconds: Math.max(0, baseT + 1.0),
        mode: "scroll",
        colorHex: "#7EE276",
        text: "可在「弹幕设置」中自由调节行数、字号、速度与不透明度",
      },
      {
        timeSeconds: Math.max(0, baseT + 1.5),
        mode: "bottom",
        colorHex: "#FFFFFF",
        text: "【底部弹幕预览】测试弹幕发射成功",
      },
    ];

    if (!settings.danmaku.enabled) {
      handlePatchDanmakuSettings({ enabled: true });
    }

    setDanmakuComments((prev) => {
      const merged = [...prev, ...samples].sort(
        (a, b) => a.timeSeconds - b.timeSeconds,
      );
      setDanmakuMatchedInfo((info) => ({
        ...info,
        count: merged.length,
        sourceLabel: info.sourceLabel || "预览测试弹幕",
      }));
      return merged;
    });
    showTransientHud("已发送测试弹幕", 1600);
  }, [
    handlePatchDanmakuSettings,
    playerState?.positionSeconds,
    settings.danmaku.delaySeconds,
    settings.danmaku.enabled,
    showTransientHud,
  ]);

  const handleSelectSpeed = useCallback(
    (nextSpeed: number) => {
      const clamped = Math.max(
        0.25,
        Math.min(4.0, Math.round(nextSpeed * 100) / 100),
      );
      setSpeed(clamped);
      void mpvApi.setSpeed(clamped).catch(() => undefined);
      setOpenPopup(null);
      showTransientHud(
        `倍速 ${Number.isInteger(clamped) ? clamped.toFixed(1) : Number(clamped.toFixed(2))}x`,
      );
    },
    [showTransientHud],
  );

  const handleSelectAudioTrack = useCallback((selection: TrackSelection) => {
    setPlayerState((prev) =>
      prev
        ? {
            ...prev,
            aid: selection.kind === "id" ? selection.id : null,
          }
        : prev,
    );
    void mpvApi.setTracks({ audio: selection }).catch(() => undefined);
    setOpenPopup(null);
  }, []);

  const handleSelectSubtitleTrack = useCallback((selection: TrackSelection) => {
    setPlayerState((prev) =>
      prev
        ? {
            ...prev,
            sid: selection.kind === "id" ? selection.id : null,
          }
        : prev,
    );
    void mpvApi.setTracks({ subtitle: selection }).catch(() => undefined);
    setOpenPopup(null);
  }, []);

  const handleSelectSecondarySubtitleTrack = useCallback(
    (selection: TrackSelection) => {
      setPlayerState((prev) =>
        prev
          ? {
              ...prev,
              secondarySid: selection.kind === "id" ? selection.id : null,
            }
          : prev,
      );
      void mpvApi
        .setTracks({ secondarySubtitle: selection })
        .catch(() => undefined);
      setOpenPopup(null);
    },
    [],
  );

  const handleLoadExternalSubtitle = useCallback(
    (filePath: string) => {
      void mpvApi
        .command(["sub-add", filePath, "select"])
        .then(() => showTransientHud("已加载外挂字幕"))
        .catch(() => undefined);
      setOpenPopup(null);
    },
    [showTransientHud],
  );

  const handleChangeZoomMode = useCallback(
    (mode: VideoZoomMode) => {
      setZoomMode(mode);
      void mpvApi.setZoomMode(mode).catch(() => undefined);
      setOpenPopup(null);
      const label =
        mode === "fit" ? "适应屏幕" : mode === "stretch" ? "拉伸" : "裁剪";
      showTransientHud(`画面比例：${label}`);
    },
    [showTransientHud],
  );

  const handleChangeShaderPreset = useCallback(
    (preset: Anime4kPreset) => {
      setShaderPreset(preset);
      setPlayerState((prev) => (prev ? { ...prev, shaderPreset: preset } : prev));
      void mpvApi
        .setShaderPreset(preset)
        .then(() => {
          showTransientHud(
            preset === "off"
              ? "Anime4K 已关闭"
              : `Anime4K 已开启：${formatAnime4kFullName(preset)}`,
            1800,
          );
          if (statsEnabled) {
            void mpvApi
              .getStats()
              .then((snap) => snap && setStats(snap))
              .catch(() => undefined);
          }
        })
        .catch((err: unknown) => {
          const msg =
            typeof err === "object" && err !== null && "message" in err
              ? String((err as { message: unknown }).message)
              : "切换 Anime4K 着色器失败，请检查 portable_config/shaders";
          showTransientHud(msg, 2200);
        });

      if (settings.player.defaultShaderPreset !== preset) {
        void updateSettings({
          ...settings,
          player: {
            ...settings.player,
            defaultShaderPreset: preset,
          },
        }).catch(() => undefined);
      }
      setOpenPopup(null);
    },
    [settings, showTransientHud, statsEnabled, updateSettings],
  );

  const handleSubtitleRuntimeUpdate = useCallback(
    (next: SubtitleRuntimeState, patch: SubtitleRuntimeOverrides) => {
      setSubtitleRuntime(next);
      void mpvApi.setSubtitleStyle(patch).catch(() => undefined);
    },
    [],
  );

  // Dynamic Custom Keyboard Shortcuts (`settings.shortcuts` + Shift+←/→ ±30s + [ / ] speed + Esc)
  useEffect(() => {
    const sc = settings.shortcuts;
    const sharedForwardAndBoost =
      (sc.seekForward || "").trim().toLowerCase() ===
      (sc.speedBoost || "").trim().toLowerCase();

    const activateBoost = () => {
      if (boostHoldActiveRef.current) return;
      if (boostHoldTimerRef.current !== null) {
        window.clearTimeout(boostHoldTimerRef.current);
        boostHoldTimerRef.current = null;
      }
      boostHoldActiveRef.current = true;
      preBoostSpeedRef.current = speed;
      setIsLongPressBoosting(true);
      void mpvApi
        .setSpeed(settings.player.longPressSpeed || 2.5)
        .catch(() => undefined);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        if (e.key === "Escape") {
          target.blur();
        }
        return;
      }

      const consumeKey = () => {
        e.preventDefault();
        e.stopPropagation();
      };

      if (e.key === "Escape") {
        consumeKey();
        if (isDanmakuModalOpen) {
          setIsDanmakuModalOpen(false);
          return;
        }
        if (isSubtitleModalOpen) {
          setIsSubtitleModalOpen(false);
          return;
        }
        if (openPopup !== null) {
          setOpenPopup(null);
          return;
        }
        if (fullscreen) {
          handleToggleFullscreen();
          return;
        }
        void handleExitPlayer();
        return;
      }

      if (
        e.shiftKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft")
      ) {
        consumeKey();
        if (!e.repeat) {
          handleSeekRelative(e.key === "ArrowRight" ? 30 : -30);
        }
        return;
      }

      if (sharedForwardAndBoost && matchesShortcutEvent(e, sc.seekForward)) {
        consumeKey();
        if (e.repeat) {
          activateBoost();
          return;
        }
        if (boostHoldTimerRef.current === null && !boostHoldActiveRef.current) {
          boostHoldTimerRef.current = window.setTimeout(() => {
            boostHoldTimerRef.current = null;
            activateBoost();
          }, 240);
        }
        return;
      }

      if (!sharedForwardAndBoost && matchesShortcutEvent(e, sc.speedBoost)) {
        consumeKey();
        activateBoost();
        return;
      }

      if (!sharedForwardAndBoost && matchesShortcutEvent(e, sc.seekForward)) {
        consumeKey();
        if (!e.repeat) {
          handleSeekRelative(settings.player.seekForwardSeconds || 10);
        }
        return;
      }

      if (matchesShortcutEvent(e, sc.seekBackward)) {
        consumeKey();
        if (!e.repeat) {
          handleSeekRelative(-(settings.player.seekBackwardSeconds || 10));
        }
        return;
      }

      if (matchesShortcutEvent(e, sc.playPause)) {
        consumeKey();
        if (!e.repeat) {
          void handleTogglePause();
        }
        return;
      }

      if (matchesShortcutEvent(e, sc.volumeUp)) {
        consumeKey();
        const next = Math.min(volumeMax, volume + 5);
        handleVolumeChange(next, false);
        showTransientHud(next > 100 ? `音量 ${next}% (增益)` : `音量 ${next}%`);
        resetIdleTimer();
        return;
      }

      if (matchesShortcutEvent(e, sc.volumeDown)) {
        consumeKey();
        const next = Math.max(0, volume - 5);
        handleVolumeChange(next, next === 0);
        showTransientHud(next > 100 ? `音量 ${next}% (增益)` : `音量 ${next}%`);
        resetIdleTimer();
        return;
      }

      if (
        matchesShortcutEvent(e, sc.toggleFullscreen) ||
        (!e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "Enter")
      ) {
        consumeKey();
        if (!e.repeat) {
          void handleToggleFullscreen();
        }
        return;
      }

      if (matchesShortcutEvent(e, sc.toggleMute)) {
        consumeKey();
        if (!e.repeat) {
          handleToggleMute();
        }
        return;
      }

      if (matchesShortcutEvent(e, sc.toggleDanmaku)) {
        consumeKey();
        if (!e.repeat) {
          handleToggleDanmaku();
        }
        return;
      }

      if (matchesShortcutEvent(e, sc.toggleStats)) {
        consumeKey();
        if (!e.repeat) {
          setStatsEnabled((prev) => !prev);
        }
        return;
      }

      if (
        (e.key === "<" || e.key === ",") &&
        (playerState?.playlistCount ?? 0) > 1
      ) {
        consumeKey();
        handlePlaylistPrev();
        return;
      }
      if (
        (e.key === ">" || e.key === ".") &&
        (playerState?.playlistCount ?? 0) > 1
      ) {
        consumeKey();
        handlePlaylistNext();
        return;
      }

      if (
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.key === "s" || e.key === "S") &&
        activeMediaSegment &&
        !isDanmakuModalOpen &&
        !isSubtitleModalOpen &&
        openPopup === null
      ) {
        const segKey = `${activeItemId}:${activeMediaSegment.kind}:${Math.round(activeMediaSegment.startSeconds)}`;
        if (!dismissedSegmentKeys[segKey]) {
          consumeKey();
          if (!e.repeat) {
            executeSkipSegment(activeMediaSegment, false);
          }
          return;
        }
      }

      if (
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.key === "d" || e.key === "D")
      ) {
        consumeKey();
        handleToggleDanmaku();
        return;
      }

      if (e.shiftKey && (e.key === "{" || e.key === "}")) {
        consumeKey();
        const delta = e.key === "{" ? -0.5 : 0.5;
        const nextDelay =
          Math.round(((settings.danmaku.delaySeconds || 0) + delta) * 10) / 10;
        handlePatchDanmakuSettings({ delaySeconds: nextDelay });
        showTransientHud(
          `弹幕同步：${nextDelay > 0 ? `+${nextDelay.toFixed(1)}` : nextDelay.toFixed(1)}s`,
          1600,
        );
        return;
      }

      if (e.key === "[" || e.key === "]") {
        consumeKey();
        const idx = SPEED_OPTIONS.findIndex((s) => Math.abs(s - speed) < 0.04);
        if (e.key === "[") {
          const nextIdx = idx > 0 ? idx - 1 : 0;
          handleSelectSpeed(SPEED_OPTIONS[nextIdx]);
        } else {
          const nextIdx =
            idx >= 0 && idx < SPEED_OPTIONS.length - 1
              ? idx + 1
              : SPEED_OPTIONS.length - 1;
          handleSelectSpeed(SPEED_OPTIONS[nextIdx]);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (
        (sharedForwardAndBoost && matchesShortcutEvent(e, sc.seekForward)) ||
        (!sharedForwardAndBoost && matchesShortcutEvent(e, sc.speedBoost)) ||
        (boostHoldActiveRef.current &&
          (e.code === (sc.speedBoost || "").split("+").pop() ||
            e.key === (sc.speedBoost || "").split("+").pop()))
      ) {
        if (boostHoldTimerRef.current !== null) {
          window.clearTimeout(boostHoldTimerRef.current);
          boostHoldTimerRef.current = null;
          if (sharedForwardAndBoost && !e.shiftKey) {
            handleSeekRelative(settings.player.seekForwardSeconds || 10);
          }
        }
        if (boostHoldActiveRef.current) {
          boostHoldActiveRef.current = false;
          setIsLongPressBoosting(false);
          const restore = preBoostSpeedRef.current || 1.0;
          setSpeed(restore);
          void mpvApi.setSpeed(restore).catch(() => undefined);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [
    activeItemId,
    activeMediaSegment,
    dismissedSegmentKeys,
    executeSkipSegment,
    fullscreen,
    handleExitPlayer,
    handlePlaylistNext,
    handlePlaylistPrev,
    handleSeekRelative,
    handleSelectSpeed,
    handleToggleDanmaku,
    handleToggleFullscreen,
    handleToggleMute,
    handleTogglePause,
    handleVolumeChange,
    isDanmakuModalOpen,
    isSubtitleModalOpen,
    openPopup,
    playerState?.playlistCount,
    resetIdleTimer,
    settings.player.longPressSpeed,
    settings.player.seekBackwardSeconds,
    settings.player.seekForwardSeconds,
    settings.shortcuts,
    showTransientHud,
    speed,
    volume,
    volumeMax,
  ]);

  // Video canvas pointer gestures: single-click = toggle pause; double-click = fullscreen; wheel = volume ±5
  const handleCanvasClick = () => {
    resetIdleTimer();
    if (openPopup !== null) {
      setOpenPopup(null);
      return;
    }
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
    }
    singleClickTimerRef.current = window.setTimeout(() => {
      singleClickTimerRef.current = null;
      void handleTogglePause();
    }, 180);
  };

  const handleCanvasDoubleClick = () => {
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = null;
    }
    void handleToggleFullscreen();
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isSubtitleModalOpen || isDanmakuModalOpen || openPopup !== null) return;
    const step = e.deltaY < 0 ? 5 : -5;
    const nextVol = Math.max(0, Math.min(volumeMax, volume + step));
    handleVolumeChange(nextVol, nextVol === 0);
    showTransientHud(
      nextVol > 100 ? `音量 ${nextVol}% (增益)` : `音量 ${nextVol}%`,
    );
    resetIdleTimer();
  };

  const audioTracks = useMemo(
    () => tracks.filter((t) => t.trackType === "audio"),
    [tracks],
  );
  const subTracks = useMemo(
    () => tracks.filter((t) => t.trackType === "sub"),
    [tracks],
  );

  const displayTitle = playerState?.title || liveSession?.title || "正在播放";
  const displaySubTitle = playerState?.subTitle || liveSession?.subTitle;
  const displayYear = playerState?.year ?? liveSession?.year;
  const showYear = Boolean(
    displayYear && String(displayYear) !== displaySubTitle?.trim(),
  );
  const displayLogoUrl = !logoLoadFailed
    ? playerState?.logoUrl || liveSession?.logoUrl
    : undefined;

  const throughputText = formatRealtimeThroughput(
    playerState?.videoBitrate,
    playerState?.audioBitrate,
  );

  const volumePercent = muted ? 0 : volume;
  const volumeFillRatio =
    volumeMax > 0 ? Math.min(100, (volumePercent / volumeMax) * 100) : 0;
  const volumeBaseMarkRatio = volumeMax > 100 ? (100 / volumeMax) * 100 : 100;
  const isVolumeBoosted = !muted && volume > 100;
  const playlistCount = playerState?.playlistCount ?? 0;
  const playlistPos = playerState?.playlistPos ?? 0;
  const hasMultiPlaylist = playlistCount > 1;

  const activeSegmentKey = activeMediaSegment
    ? `${activeItemId}:${activeMediaSegment.kind}:${Math.round(activeMediaSegment.startSeconds)}`
    : "";
  const showSkipSegmentPill = Boolean(
    activeMediaSegment &&
      !isWindowDragging &&
      !errorInfo &&
      !dismissedSegmentKeys[activeSegmentKey] &&
      ((activeMediaSegment.kind === "outro" ||
        activeMediaSegment.kind === "preview"
        ? skipOutroMode
        : skipIntroMode) === "prompt"),
  );
  const skipOutroWillJumpNext = Boolean(
    activeMediaSegment &&
      activeMediaSegment.kind === "outro" &&
      hasMultiPlaylist &&
      playlistPos < playlistCount - 1 &&
      ((playerState?.durationSeconds ?? 0) <= 0 ||
        activeMediaSegment.endSeconds >= (playerState?.durationSeconds ?? 0) - 8),
  );

  return (
    <div
      ref={osdRootRef}
      tabIndex={-1}
      onMouseMove={resetIdleTimer}
      onWheel={handleCanvasWheel}
      className={cn(
        "relative h-screen w-screen overflow-hidden bg-transparent text-[#F5F7FA] outline-none select-none",
        !isOsdVisible && "cursor-none",
      )}
    >
      {/* Transparent click/double-click hit canvas directly over mpv D3D11 surface */}
      <div
        onClick={handleCanvasClick}
        onDoubleClick={handleCanvasDoubleClick}
        className="absolute inset-0 z-10 bg-transparent"
      />

      {/* Top readability vignette ONLY when controls are visible (preserves 100% pure video when idle) */}
      <div
        className={cn(
          "pointer-events-none fixed inset-x-0 top-0 z-15 h-[112px] bg-gradient-to-b from-black/68 via-black/25 to-transparent transition-opacity duration-200",
          isOsdVisible ? "opacity-100" : "opacity-0",
        )}
      />

      {/* Always-mounted High-FPS HTML5 `<canvas>` Danmaku Layer (`z-[18]`, stays visible when OSD auto-hides!) */}
      <PlayerDanmakuCanvas
        comments={danmakuComments}
        settings={settings.danmaku}
        positionSeconds={playerState?.positionSeconds ?? 0}
        paused={paused}
        suspended={isWindowDragging}
        buffering={Boolean(playerState?.buffering)}
        playbackSpeed={
          isLongPressBoosting ? settings.player.longPressSpeed || 2.5 : speed
        }
      />

      {/* Top-Left subtle Back / Exit button (`← 退出播放`) — shifts right if top-left stats overlay is active */}
      <div
        className={cn(
          "fixed top-[16px] z-30 transition-opacity duration-200",
          statsEnabled ? "right-[108px]" : "left-[24px]",
          isOsdVisible ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleExitPlayer();
          }}
          className="flex h-[34px] items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#12161C]/72 px-3.5 text-[12.5px] font-medium text-white/90 shadow-[0_4px_16px_rgba(0,0,0,0.4)] backdrop-blur-xl hover:bg-[#1E242D]/90 hover:text-white transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>退出播放</span>
        </button>
      </div>

      {/* Top-Right real-time bitrate / speed readout (`55_player_fullscreen.png`: `4.8 MB/s`) — follows HUD visibility */}
      {/* Top Transparent Window Drag Region (Non-Fullscreen, custom 120Hz Win32 drag bypassing SC_MOVE DWM stall) */}
      {!fullscreen && (
        <div
          onMouseDown={(e) => {
            if (e.button === 0) {
              e.preventDefault();
              e.stopPropagation();
              void mpvApi.beginWindowDrag().catch(() => undefined);
            }
          }}
          onClick={(e) => e.stopPropagation()}
          title="按住拖动窗口"
          className="fixed inset-x-0 top-0 z-[22] h-[36px] select-none bg-transparent"
        />
      )}

      {throughputText && (
        <div
          style={{
            textShadow: "0 1px 3px rgba(0,0,0,0.92), 0 0 2px #000000",
          }}
          className={cn(
            "pointer-events-none fixed top-[12px] right-[16px] z-25 text-[11.5px] font-semibold text-white/85 tabular-nums transition-opacity duration-200",
            isOsdVisible ? "opacity-100" : "opacity-0",
          )}
        >
          {throughputText}
        </div>
      )}

      {/* Top-Center HUD indicators: Long-Press 2.5x Boost or Transient Seek/Volume/Danmaku Toast */}
      {(isLongPressBoosting || hudToast) && (
        <div className="pointer-events-none fixed top-[22px] left-1/2 z-30 max-w-[78vw] -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#12161C]/88 px-4 py-1.5 text-[12.5px] font-semibold text-[#F5F7FA] tabular-nums shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-xl">
            {isLongPressBoosting ? (
              <>
                <FastForward className="h-3.5 w-3.5 animate-pulse text-white" />
                <span>
                  倍速播放中 {(settings.player.longPressSpeed || 2.5).toFixed(1)}x
                </span>
              </>
            ) : (
              <span className="truncate">{hudToast}</span>
            )}
          </div>
        </div>
      )}

      {/* Center Buffering Spinner (`playerState.buffering`) */}
      {playerState?.buffering && !errorInfo && (
        <div className="pointer-events-none fixed inset-0 z-20 grid place-items-center">
          <div className="flex flex-col items-center gap-2.5 rounded-2xl bg-black/45 px-5 py-4 backdrop-blur-md">
            <Loader2 className="h-8 w-8 animate-spin text-white" />
            <span className="text-[12px] font-medium text-white/85 tabular-nums">
              正在缓冲{throughputText ? ` · ${throughputText}` : "..."}
            </span>
          </div>
        </div>
      )}

      {/* Error Overlay (`mpv://error`, e.g., `MPV_NOT_FOUND` or stream failure) */}
      {errorInfo && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-40 grid place-items-center bg-black/60 backdrop-blur-sm"
        >
          <div className="w-[420px] rounded-[20px] border border-white/[0.12] bg-[#161B22] p-6 text-[#F5F7FA] shadow-[0_24px_64px_rgba(0,0,0,0.7)]">
            <div className="flex items-center gap-3 text-[#FF5A5F]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 className="text-[16px] font-bold text-[#F5F7FA]">
                播放启动失败
              </h3>
            </div>
            <div className="mt-2.5 text-[13px] leading-relaxed text-white/80">
              {errorInfo.message}
            </div>
            <div className="mt-1.5 font-mono text-[11.5px] text-white/45">
              错误代码: {errorInfo.code}
            </div>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              {errorInfo.code === "MPV_NOT_FOUND" && onExit && (
                <button
                  type="button"
                  onClick={() => {
                    onExit();
                    openSettings("external_player");
                  }}
                  className="h-[36px] rounded-full border border-white/[0.14] bg-[#20262E] px-4 text-[12.5px] font-medium text-[#F5F7FA] hover:bg-[#2A313B] transition"
                >
                  配置 mpv 路径
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setErrorInfo(null);
                  void mpvApi
                    .getState()
                    .then((s) => s && applyPlayerSnapshot(s))
                    .catch(() => undefined);
                }}
                className="flex h-[36px] items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#20262E] px-4 text-[12.5px] font-medium text-[#F5F7FA] hover:bg-[#2A313B] transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重试</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExitPlayer()}
                className="h-[36px] rounded-full bg-[#F5F7FA] px-5 text-[12.5px] font-semibold text-[#0E1318] hover:bg-white transition"
              >
                退出
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top-Left Kernel Diagnostics Overlay (`62_player_stats.png` — NO opaque box!) */}
      {statsEnabled && (
        <PlayerStatsOverlay
          stats={stats}
          state={playerState}
          session={liveSession}
          shaderPreset={shaderPreset}
        />
      )}

      {/* Floating Skip Intro / Outro / Recap Pill (stays visible & clickable even when OSD auto-hides) */}
      {showSkipSegmentPill && activeMediaSegment && (
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className={cn(
            "fixed right-[32px] z-30 flex items-center overflow-hidden rounded-full border border-white/[0.2] bg-[#12161C]/86 shadow-[0_10px_32px_rgba(0,0,0,0.62)] backdrop-blur-xl transition-all duration-200",
            isOsdVisible ? "bottom-[118px]" : "bottom-[36px]",
          )}
        >
          <button
            type="button"
            onClick={() => executeSkipSegment(activeMediaSegment, false)}
            title={`${formatSegmentSourceLabel(activeMediaSegment.source)} · ${formatClockDuration(activeMediaSegment.startSeconds, true)} - ${formatClockDuration(activeMediaSegment.endSeconds, true)} (快捷键 S)`}
            className="flex h-[40px] cursor-pointer items-center gap-2 pl-4 pr-3.5 text-[13.5px] font-semibold text-[#F5F7FA] hover:bg-white/[0.12] active:scale-[0.98] transition"
          >
            <SkipForward className="h-[15px] w-[15px] fill-current text-[#F5B82E]" />
            <span>
              {skipOutroWillJumpNext
                ? "跳过片尾 · 下一集"
                : `跳过${activeMediaSegment.label}`}
            </span>
            <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-[10.5px] font-medium text-white/75">
              S
            </span>
          </button>
          <button
            type="button"
            aria-label="忽略此次跳过提示"
            title="忽略此次提示"
            onClick={() =>
              setDismissedSegmentKeys((prev) => ({
                ...prev,
                [activeSegmentKey]: true,
              }))
            }
            className="grid h-[40px] w-[34px] cursor-pointer place-items-center border-l border-white/[0.1] text-white/60 hover:bg-white/[0.1] hover:text-white transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* BottomOSD Layer: Vignette + Watermark + Scrubber + Transport Bar (`55_player_fullscreen.png`) */}
      <div
        className={cn(
          "transition-opacity duration-200",
          isOsdVisible ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        {/* Bottom Readability Scrim ONLY when controls are visible */}
        <div
          style={{
            background:
              "linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.40) 55%, transparent 100%)",
          }}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-15 h-[196px]"
        />

        {/* Bottom-Left Media Watermark (`left: 32px, bottom: 106px` per `DESIGN_SPEC_MVP.md` #6) */}
        <div className="pointer-events-none fixed left-[32px] bottom-[106px] z-20 max-w-[46vw]">
          {displayLogoUrl ? (
            <img
              src={displayLogoUrl}
              alt={displayTitle}
              onError={() => setLogoLoadFailed(true)}
              className="max-h-[56px] max-w-[210px] w-auto object-contain object-left-bottom drop-shadow-[0_2px_8px_rgba(0,0,0,0.82)]"
            />
          ) : (
            <div className="truncate text-[20px] font-bold tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.88)]">
              {displayTitle}
            </div>
          )}

          {(displaySubTitle || showYear) && (
            <div className="mt-1 flex items-center gap-2 text-[13px] font-medium text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)] tabular-nums">
              {displaySubTitle && (
                <span className="truncate">{displaySubTitle}</span>
              )}
              {displaySubTitle && showYear && (
                <span className="text-white/55">·</span>
              )}
              {showYear && <span>{displayYear}</span>}
            </div>
          )}
        </div>

        {/* Timeline Scrubber (`left: 32px, right: 32px, bottom: 68px`) */}
        <PlayerScrubber
          itemId={activeItemId || undefined}
          mediaSourceId={activeMediaSourceId}
          positionSeconds={playerState?.positionSeconds ?? 0}
          durationSeconds={playerState?.durationSeconds ?? 0}
          bufferedSeconds={playerState?.bufferedSeconds ?? 0}
          chapters={playerState?.chapters ?? []}
          segments={mediaSegments}
          chapterDisplayMode={settings.library.showChapters}
          onSeek={handleSeekAbsolute}
          onScrubStateChange={setIsScrubbing}
        />

        {/* Bottom Transport Row (`left: 24px, right: 24px, bottom: 16px, height: 44px`) */}
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="fixed left-[24px] right-[24px] bottom-[16px] z-20 flex h-[44px] items-center justify-between"
        >
          {/* Left Cluster: 42px Solid `#F5F7FA` Play/Pause Circle + Optional Prev/Next Ep + Mute + Volume Slider */}
          <div className="flex items-center gap-3">
            {hasMultiPlaylist && (
              <button
                type="button"
                onClick={handlePlaylistPrev}
                disabled={playlistPos <= 0}
                title={`上一集 (<) · ${playlistPos + 1}/${playlistCount}`}
                aria-label="上一集"
                className="grid h-[32px] w-[32px] place-items-center rounded-[8px] text-white/90 hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-35 transition"
              >
                <SkipBack className="h-[17px] w-[17px] fill-current" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleTogglePause()}
              aria-label={paused ? "播放" : "暂停"}
              className="grid h-[42px] w-[42px] place-items-center rounded-full bg-[#F5F7FA] text-[#0E1318] shadow-[0_2px_10px_rgba(0,0,0,0.45)] hover:bg-white active:scale-95 transition"
            >
              {paused ? (
                <Play className="h-[18px] w-[18px] translate-x-[1px] fill-[#0E1318]" />
              ) : (
                <Pause className="h-[18px] w-[18px] fill-[#0E1318]" />
              )}
            </button>

            {hasMultiPlaylist && (
              <button
                type="button"
                onClick={handlePlaylistNext}
                disabled={playlistPos >= playlistCount - 1}
                title={`下一集 (>) · ${playlistPos + 1}/${playlistCount}`}
                aria-label="下一集"
                className="grid h-[32px] w-[32px] place-items-center rounded-[8px] text-white/90 hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-35 transition"
              >
                <SkipForward className="h-[17px] w-[17px] fill-current" />
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? "取消静音" : "静音"}
              className="grid h-[34px] w-[34px] place-items-center rounded-[8px] text-white/90 hover:bg-white/[0.12] hover:text-white transition"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-[19px] w-[19px]" />
              ) : volume < 50 ? (
                <Volume1 className="h-[19px] w-[19px]" />
              ) : (
                <Volume2 className="h-[19px] w-[19px]" />
              )}
            </button>

            {/* Inline Volume Slider with optional >100% software boost zone */}
            <div className="flex items-center gap-2">
              <div className="group relative flex h-[24px] w-[104px] items-center">
                <div className="relative h-[4px] w-full overflow-hidden rounded-full bg-white/30">
                  <div
                    style={{
                      width: `${Math.min(volumeFillRatio, volumeBaseMarkRatio)}%`,
                    }}
                    className="h-full bg-white"
                  />
                  {isVolumeBoosted && (
                    <div
                      style={{
                        left: `${volumeBaseMarkRatio}%`,
                        width: `${Math.max(0, volumeFillRatio - volumeBaseMarkRatio)}%`,
                      }}
                      className="absolute top-0 h-full bg-[#F5B82E]"
                    />
                  )}
                </div>
                {volumeMax > 100 && (
                  <div
                    style={{ left: `${volumeBaseMarkRatio}%` }}
                    className="pointer-events-none absolute top-1/2 h-[8px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/55"
                  />
                )}
                <div
                  style={{ left: `${volumeFillRatio}%` }}
                  className={cn(
                    "pointer-events-none absolute top-1/2 h-[13px] w-[13px] -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_1px_4px_rgba(0,0,0,0.5)] transition-colors",
                    isVolumeBoosted ? "bg-[#F5B82E]" : "bg-white",
                  )}
                />
                <input
                  type="range"
                  aria-label="音量"
                  min={0}
                  max={volumeMax}
                  step={1}
                  value={volumePercent}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    handleVolumeChange(next, next === 0);
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>
              <span
                className={cn(
                  "min-w-[38px] text-[12px] font-medium tabular-nums select-none transition-colors",
                  isVolumeBoosted ? "text-[#F5B82E]" : "text-white/75",
                )}
              >
                {volumePercent}%
              </span>
            </div>
          </div>

          {/* Right Cluster: Speed (`1.0x`), Danmaku (`弹`), Audio (`♪`), Sub (`CC`), Secondary Sub (`[═]`), Settings (`⚙`), Fullscreen (`⤡`) */}
          <div className="flex items-center gap-3">
            {/* 1. Speed Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopup((prev) => (prev === "speed" ? null : "speed"))
                }
                title="播放倍速 ([ / ])"
                className={cn(
                  "flex h-[34px] items-center justify-center rounded-[8px] px-2.5 text-[13.5px] font-semibold text-white tabular-nums transition",
                  openPopup === "speed"
                    ? "bg-white/[0.16]"
                    : "hover:bg-white/[0.12]",
                )}
              >
                {Number.isInteger(speed)
                  ? `${speed.toFixed(1)}x`
                  : `${Number(speed.toFixed(2))}x`}
              </button>
              {openPopup === "speed" && (
                <div className="absolute bottom-[46px] right-0 z-30">
                  <PlayerSpeedPopup
                    currentSpeed={speed}
                    onSelectSpeed={handleSelectSpeed}
                  />
                </div>
              )}
            </div>

            {/* 2. Danmaku Quick Toggle (`弹` + count / loading dot) */}
            <button
              type="button"
              onClick={handleToggleDanmaku}
              title={
                settings.danmaku.enabled
                  ? isDanmakuLoading
                    ? "正在自动匹配弹幕..."
                    : danmakuComments.length > 0
                      ? `关闭弹幕 (已加载 ${danmakuComments.length} 条)`
                      : danmakuError || "关闭弹幕"
                  : "开启弹幕"
              }
              aria-label="切换弹幕显示"
              className="flex h-[34px] min-w-[34px] items-center justify-center rounded-[8px] px-1.5 text-white hover:bg-white/[0.12] transition"
            >
              <DanmakuTransportControl
                enabled={settings.danmaku.enabled}
                loading={isDanmakuLoading}
                count={danmakuComments.length}
              />
            </button>

            {/* 3. Audio Track (`♪`) */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopup((prev) => (prev === "audio" ? null : "audio"))
                }
                title="音频轨道"
                className={cn(
                  "grid h-[34px] w-[34px] place-items-center rounded-[8px] text-white transition",
                  openPopup === "audio"
                    ? "bg-white/[0.16]"
                    : "hover:bg-white/[0.12]",
                )}
              >
                <EighthNoteIcon className="h-[18px] w-[18px]" />
              </button>
              {openPopup === "audio" && (
                <div className="absolute bottom-[46px] right-0 z-30">
                  <PlayerTrackPopup
                    title="音频轨道"
                    tracks={audioTracks}
                    activeId={playerState?.aid ?? null}
                    onSelect={handleSelectAudioTrack}
                  />
                </div>
              )}
            </div>

            {/* 4. Primary Subtitle (`CC`) */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopup((prev) => (prev === "sub" ? null : "sub"))
                }
                title="主字幕"
                className={cn(
                  "grid h-[34px] w-[34px] place-items-center rounded-[8px] text-white transition",
                  openPopup === "sub"
                    ? "bg-white/[0.16]"
                    : "hover:bg-white/[0.12]",
                )}
              >
                <PrimaryCcIcon className="h-[19px] w-[19px]" />
              </button>
              {openPopup === "sub" && (
                <div className="absolute bottom-[46px] right-0 z-30">
                  <PlayerTrackPopup
                    title="主字幕轨道"
                    tracks={subTracks}
                    activeId={playerState?.sid ?? null}
                    onSelect={handleSelectSubtitleTrack}
                    allowExternalSubLoad
                    onLoadExternalSubtitle={handleLoadExternalSubtitle}
                  />
                </div>
              )}
            </div>

            {/* 5. Secondary Subtitle (`[═]`) */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopup((prev) =>
                    prev === "secondarySub" ? null : "secondarySub",
                  )
                }
                title="次字幕"
                className={cn(
                  "grid h-[34px] w-[34px] place-items-center rounded-[8px] text-white transition",
                  openPopup === "secondarySub"
                    ? "bg-white/[0.16]"
                    : "hover:bg-white/[0.12]",
                )}
              >
                <SecondarySubIcon className="h-[19px] w-[19px]" />
              </button>
              {openPopup === "secondarySub" && (
                <div className="absolute bottom-[46px] right-0 z-30">
                  <PlayerTrackPopup
                    title="次字幕轨道"
                    tracks={subTracks}
                    activeId={playerState?.secondarySid ?? null}
                    onSelect={handleSelectSecondarySubtitleTrack}
                  />
                </div>
              )}
            </div>

            {/* 6. Settings Gear (`⚙`) */}
            <button
              type="button"
              onClick={() =>
                setOpenPopup((prev) => (prev === "settings" ? null : "settings"))
              }
              title="播放设置"
              className={cn(
                "grid h-[34px] w-[34px] place-items-center rounded-[8px] text-white transition",
                openPopup === "settings"
                  ? "bg-white/[0.16]"
                  : "hover:bg-white/[0.12]",
              )}
            >
              <Settings className="h-[18px] w-[18px]" />
            </button>

            {/* 7. Fullscreen Toggle (`⤡` / `⛶`) */}
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              title={fullscreen ? "退出全屏" : "全屏"}
              className="grid h-[34px] w-[34px] place-items-center rounded-[8px] text-white hover:bg-white/[0.12] transition"
            >
              <FullscreenCornersIcon
                isFullscreen={fullscreen}
                className="h-[18px] w-[18px]"
              />
            </button>
          </div>
        </div>
      </div>

      {/* Right-aligned upward Settings Popup + Zoom/Anime4K Cascading Submenus (`56`–`58`) */}
      {openPopup === "settings" && (
        <PlayerSettingsPopup
          zoomMode={zoomMode}
          shaderPreset={shaderPreset}
          danmakuEnabled={settings.danmaku.enabled}
          danmakuCount={danmakuComments.length}
          statsEnabled={statsEnabled}
          onChangeZoomMode={handleChangeZoomMode}
          onChangeShaderPreset={handleChangeShaderPreset}
          onOpenSubtitleModal={() => {
            setOpenPopup(null);
            setIsSubtitleModalOpen(true);
          }}
          onOpenDanmakuModal={() => {
            setOpenPopup(null);
            setIsDanmakuModalOpen(true);
          }}
          onToggleStats={() => {
            setStatsEnabled((prev) => !prev);
            setOpenPopup(null);
          }}
        />
      )}

      {/* 2-Page Subtitle Settings Modal (`59`–`60`) */}
      {isSubtitleModalOpen && (
        <PlayerSubtitleModal
          state={subtitleRuntime}
          onUpdate={handleSubtitleRuntimeUpdate}
          onClose={() => setIsSubtitleModalOpen(false)}
        />
      )}

      {/* 3-Page Danmaku Settings, Blocking & Source Matcher Modal (`61`) */}
      {isDanmakuModalOpen && (
        <PlayerDanmakuModal
          settings={settings.danmaku}
          matchedInfo={danmakuMatchedInfo}
          blockedCount={danmakuFilterStats.blockedCount}
          mergedCount={danmakuFilterStats.mergedCount}
          isAutoMatching={isDanmakuLoading}
          danmakuError={danmakuError}
          initialCandidates={danmakuCandidates}
          defaultKeyword={displayTitle}
          onPatchSettings={handlePatchDanmakuSettings}
          onDanmakuLoaded={(res, notice, opts) => {
            if (opts?.merge && res.comments.length > 0) {
              setDanmakuComments((prev) => {
                const merged = mergeDanmakuPools(prev, res.comments);
                setDanmakuMatchedInfo((info) => ({
                  ...info,
                  matched: true,
                  count: merged.length,
                  sourceLabel: "多源合并弹幕",
                }));
                return merged;
              });
              setDanmakuError(null);
              showTransientHud(notice, 2000);
              return;
            }
            applyDanmakuResult(res);
            if (activeItemId && opts?.episodeId) {
              saveDanmakuVideoMemory(activeItemId, {
                episodeId: opts.episodeId,
                animeTitle: res.animeTitle,
                episodeTitle: res.episodeTitle,
              });
            }
            if (res.comments.length > 0) {
              setDanmakuError(null);
            }
            showTransientHud(notice, 2000);
          }}
          onInjectTestDanmaku={handleInjectTestDanmaku}
          onClose={() => setIsDanmakuModalOpen(false)}
        />
      )}
    </div>
  );
};
