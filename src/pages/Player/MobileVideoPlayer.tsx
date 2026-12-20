import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  FastForward,
  Info,
  ListVideo,
  MessageSquareText,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scaling,
  SkipBack,
  SkipForward,
  Subtitles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { danmakuApi, embyApi } from "@/services";
import { mobileMediaApi } from "@/services/mobileMediaApi";
import { useAppStore } from "@/stores/AppStore";
import { emitBrowseRefresh } from "@/components/shell/browseBridge";
import type { MobilePlayerSession } from "@/lib/mobilePlayerBus";
import {
  argbHexToCss,
  buildMobilePlayableUrl,
  collectMobileSubtitles,
  mapZoomModeToFitMode,
  pickPreferredSubtitleIndex,
  type MobileFitMode,
} from "@/lib/mobileMedia";
import {
  findActiveMediaSegment,
  formatSegmentSourceLabel,
} from "@/lib/mediaSegments";
import {
  getActiveSubtitleCues,
  getAssAnchorTranslate,
  parseSubtitleText,
  resolveCuePosition,
  type SubtitleCue,
} from "@/lib/mobileSubtitles";
import { PlayerDanmakuCanvas } from "./PlayerDanmakuCanvas";
import { cn } from "@/lib/format";
import type { DanmakuComment, ExternalSubtitleTrack, MediaSegment } from "@/types";

interface MobileVideoPlayerProps {
  session: MobilePlayerSession;
  onExit: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const FIT_MODE_LABELS: Record<MobileFitMode, string> = {
  contain: "适应",
  cover: "填充",
  fill: "拉伸",
};
const FIT_MODE_ORDER: MobileFitMode[] = ["contain", "cover", "fill"];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function getTouchAngle(t1: React.Touch, t2: React.Touch): number {
  return (Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180) / Math.PI;
}

export const MobileVideoPlayer: React.FC<MobileVideoPlayerProps> = ({
  session,
  onExit,
}) => {
  const { settings } = useAppStore();
  const seekForwardSeconds = settings.player.seekForwardSeconds || 10;
  const seekBackwardSeconds = settings.player.seekBackwardSeconds || 10;
  // iOS/iPadOS AVPlayer drops frames above 2.0x on HLS; cap mobile playback speed at 2.0x for smooth playback
  const longPressSpeed = Math.min(2.0, settings.player.longPressSpeed || 2.0);
  const watchedThresholdPercent = settings.player.watchedThresholdPercent || 80;
  const skipIntroMode = settings.player.skipIntroMode ?? "prompt";
  const skipOutroMode = settings.player.skipOutroMode ?? "prompt";
  const skipUseOnlineDb = settings.player.skipUseOnlineDb ?? true;
  const skipFeatureEnabled = skipIntroMode !== "off" || skipOutroMode !== "off";

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [streamUrl, setStreamUrl] = useState(session.streamUrl);
  const [title, setTitle] = useState(session.title);
  const [subTitle, setSubTitle] = useState(session.subTitle);
  const [activeItemId, setActiveItemId] = useState(session.itemId);
  const [activeMediaSourceId, setActiveMediaSourceId] = useState(session.mediaSourceId);
  const [activePlaySessionId, setActivePlaySessionId] = useState(session.playSessionId);
  const [playlistIndex, setPlaylistIndex] = useState(session.initialPlaylistIndex ?? 0);

  // Subtitles state (honors `settings.player.preferredSubLang`)
  const [subtitleTracks, setSubtitleTracks] = useState<ExternalSubtitleTrack[]>(
    session.externalSubtitles ?? [],
  );
  const [activeSubtitleIndex, setActiveSubtitleIndex] = useState<number | null>(() =>
    pickPreferredSubtitleIndex(
      session.externalSubtitles ?? [],
      settings.player.preferredSubLang,
      session.defaultSubtitleIndex,
    ),
  );
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState<number>(0);
  const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);

  // Danmaku state (synced with `settings.danmaku`)
  const [danmakuEnabled, setDanmakuEnabled] = useState(settings.danmaku.enabled);
  const [danmakuComments, setDanmakuComments] = useState<DanmakuComment[]>([]);
  const [danmakuStatus, setDanmakuStatus] = useState<string>("匹配中...");

  // Media segments (Skip Intro / Outro / Recap)
  const [mediaSegments, setMediaSegments] = useState<MediaSegment[]>([]);
  const [dismissedSegmentKeys, setDismissedSegmentKeys] = useState<Record<string, boolean>>({});
  const autoSkippedSegmentKeysRef = useRef<Set<string>>(new Set());

  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [isSeeking, setIsSeeking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(session.startPositionSec || 0);
  const [subtitleTime, setSubtitleTime] = useState(session.startPositionSec || 0);
  const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null);
  const [duration, setDuration] = useState(session.durationSec || 0);
  const [videoSize, setVideoSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1024,
    h: typeof window !== "undefined" ? window.innerHeight : 768,
  }));
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [brightness, setBrightness] = useState(1);
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [fitMode, setFitMode] = useState<MobileFitMode>(() =>
    mapZoomModeToFitMode(settings.player.defaultZoomMode),
  );

  const [osdVisible, setOsdVisible] = useState(true);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [episodeDrawerOpen, setEpisodeDrawerOpen] = useState(false);
  const [statsVisible, setStatsVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hudText, setHudText] = useState<string | null>(null);
  const [sideBarOverlay, setSideBarOverlay] = useState<"brightness" | "volume" | null>(null);
  const [longPressActive, setLongPressActive] = useState(false);

  const osdTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const sideBarTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; x: number }>({ time: 0, x: 0 });
  const singleTapTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const savedSpeedRef = useRef<number>(1);
  const pendingStartPosRef = useRef<number>(session.startPositionSec || 0);
  const initialSeekDoneRef = useRef<boolean>(false);
  const autoPlayAttemptedRef = useRef<boolean>(false);
  const isScrubbingRef = useRef<boolean>(false);
  const watchedMarkedItemRef = useRef<string | null>(null);
  const volumeRef = useRef<number>(1);
  const mutedRef = useRef<boolean>(false);
  const lastHwUpdateRef = useRef<number>(0);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Track viewport resize / orientation change so ASS subtitle coordinates stay locked to the video frame
  useEffect(() => {
    const onResize = () => {
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Frame-accurate subtitle clock: prefers `video.requestVideoFrameCallback` (`metadata.mediaTime`,
  // which reflects the exact video frame currently painted on screen on iOS 15.4+ / modern WebView)
  // and falls back to `requestAnimationFrame` + `video.currentTime`.
  useEffect(() => {
    const v = videoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (
            cb: (now: number, metadata: { mediaTime: number }) => void,
          ) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        })
      | null;
    if (!v) return;

    let cancelled = false;
    let lastSynced = -1;

    if (typeof v.requestVideoFrameCallback === "function") {
      let rvfcId = 0;
      const onFrame = (_now: number, metadata: { mediaTime: number }) => {
        if (cancelled) return;
        if (!isScrubbingRef.current && !v.seeking) {
          const t = Number.isFinite(metadata.mediaTime) ? metadata.mediaTime : v.currentTime;
          if (Math.abs(t - lastSynced) >= 0.02) {
            lastSynced = t;
            setSubtitleTime(t);
          }
        }
        rvfcId = v.requestVideoFrameCallback!(onFrame);
      };
      rvfcId = v.requestVideoFrameCallback(onFrame);
      return () => {
        cancelled = true;
        if (typeof v.cancelVideoFrameCallback === "function") {
          v.cancelVideoFrameCallback(rvfcId);
        }
      };
    }

    let rafId = 0;
    const tick = () => {
      if (cancelled) return;
      if (!isScrubbingRef.current && !v.seeking) {
        const t = v.currentTime;
        if (Math.abs(t - lastSynced) >= 0.025) {
          lastSynced = t;
          setSubtitleTime(t);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [streamUrl]);

  // Compute exact rendered video rectangle inside the viewport (accounting for letterbox/pillarbox black bars)
  const videoRect = useMemo(() => {
    const vw = viewportSize.w || 1;
    const vh = viewportSize.h || 1;
    if (fitMode === "fill" || videoSize.w <= 0 || videoSize.h <= 0) {
      return { left: 0, top: 0, width: vw, height: vh };
    }
    const videoAspect = videoSize.w / videoSize.h;
    const viewAspect = vw / vh;
    if (fitMode === "contain") {
      if (viewAspect > videoAspect) {
        const width = vh * videoAspect;
        return { left: (vw - width) / 2, top: 0, width, height: vh };
      }
      const height = vw / videoAspect;
      return { left: 0, top: (vh - height) / 2, width: vw, height };
    }
    // `cover`: video fills viewport and overflows one axis
    if (viewAspect > videoAspect) {
      const height = vw / videoAspect;
      return { left: 0, top: (vh - height) / 2, width: vw, height };
    }
    const width = vh * videoAspect;
    return { left: (vw - width) / 2, top: 0, width, height: vh };
  }, [fitMode, videoSize.h, videoSize.w, viewportSize.h, viewportSize.w]);

  const effectiveDanmakuSettings = useMemo(
    () => ({
      ...settings.danmaku,
      enabled: danmakuEnabled,
    }),
    [danmakuEnabled, settings.danmaku],
  );

  // Fetch initial real hardware brightness & volume on mount
  useEffect(() => {
    void mobileMediaApi
      .getBrightness()
      .then((val) => {
        if (Number.isFinite(val) && val > 0) setBrightness(val);
      })
      .catch(() => undefined);
    void mobileMediaApi
      .getVolume()
      .then((val) => {
        if (Number.isFinite(val) && val >= 0) setVolume(val);
      })
      .catch(() => undefined);
  }, []);

  // Prevent iOS WKWebView long-press text selection magnifier (loupe) and caret
  // by intercepting touchstart with `{ passive: false }` outside interactive OSD controls.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeTouchStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest("[data-osd-interactive='true']")) {
        return;
      }
      e.preventDefault();
    };
    el.addEventListener("touchstart", onNativeTouchStart, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onNativeTouchStart);
    };
  }, []);

  const gestureRef = useRef<{
    mode: "none" | "seek" | "brightness" | "volume" | "pinch";
    startX: number;
    startY: number;
    startTime: number;
    startBrightness: number;
    startVolume: number;
    seekTarget: number;
    pinchStartDist: number;
    pinchStartAngle: number;
    pinchStartScale: number;
    pinchStartRotation: number;
    moved: boolean;
  }>({
    mode: "none",
    startX: 0,
    startY: 0,
    startTime: 0,
    startBrightness: 1,
    startVolume: 1,
    seekTarget: 0,
    pinchStartDist: 0,
    pinchStartAngle: 0,
    pinchStartScale: 1,
    pinchStartRotation: 0,
    moved: false,
  });

  const showHud = useCallback((text: string, durationMs = 1200) => {
    setHudText(text);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudText(null), durationMs);
  }, []);

  const showSideBar = useCallback((kind: "brightness" | "volume", durationMs = 1000) => {
    setSideBarOverlay(kind);
    if (sideBarTimerRef.current) window.clearTimeout(sideBarTimerRef.current);
    sideBarTimerRef.current = window.setTimeout(() => setSideBarOverlay(null), durationMs);
  }, []);

  const resetOsdTimer = useCallback(() => {
    setOsdVisible(true);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdVisible(false);
      setSpeedMenuOpen(false);
      setSubtitleMenuOpen(false);
    }, 3500);
  }, []);

  const tryAutoPlay = useCallback((video: HTMLVideoElement | null) => {
    if (!video || autoPlayAttemptedRef.current) return;
    autoPlayAttemptedRef.current = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          setPaused(false);
        })
        .catch(() => {
          setPaused(video.paused);
        });
    } else {
      setPaused(video.paused);
    }
  }, []);

  // Reset autoplay flag & attempt immediate playback when streamUrl changes
  useEffect(() => {
    autoPlayAttemptedRef.current = false;
    setPaused(true);
    const v = videoRef.current;
    if (v) {
      v.load();
      tryAutoPlay(v);
    }
  }, [streamUrl, tryAutoPlay]);

  const togglePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v
        .play()
        .then(() => setPaused(false))
        .catch(() => setPaused(true));
      showHud("继续播放", 800);
    } else {
      v.pause();
      setPaused(true);
      showHud("已暂停", 800);
    }
    resetOsdTimer();
  }, [resetOsdTimer, showHud]);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    showHud(v.muted ? "已静音" : "已取消静音", 900);
    resetOsdTimer();
  }, [resetOsdTimer, showHud]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const maxDur = Number.isFinite(v.duration) ? v.duration : duration;
      const next = Math.max(0, Math.min(maxDur || 0, v.currentTime + delta));
      setIsSeeking(true);
      v.currentTime = next;
      setCurrentTime(next);
      showHud(`${delta >= 0 ? "+" : ""}${delta}s · ${formatTime(next)}`);
      resetOsdTimer();
    },
    [duration, resetOsdTimer, showHud],
  );

  const cycleFitMode = useCallback(() => {
    setFitMode((prev) => {
      const idx = FIT_MODE_ORDER.indexOf(prev);
      const next = FIT_MODE_ORDER[(idx + 1) % FIT_MODE_ORDER.length];
      showHud(`画面模式：${FIT_MODE_LABELS[next]}`);
      return next;
    });
    resetOsdTimer();
  }, [resetOsdTimer, showHud]);

  const resetTransform = useCallback(() => {
    setScale(1);
    setRotation(0);
    setFitMode("contain");
    showHud("画面已还原");
    resetOsdTimer();
  }, [resetOsdTimer, showHud]);

  const handleExit = useCallback(() => {
    const v = videoRef.current;
    const posTicks = Math.floor((v?.currentTime ?? currentTime) * 10_000_000);
    void embyApi
      .reportStopped({
        itemId: activeItemId,
        mediaSourceId: activeMediaSourceId,
        playSessionId: activePlaySessionId,
        positionTicks: posTicks,
      })
      .catch(() => undefined);
    emitBrowseRefresh();
    onExit();
  }, [activeItemId, activeMediaSourceId, activePlaySessionId, currentTime, onExit]);

  const switchEpisode = useCallback(
    async (nextIndex: number) => {
      const queue = session.playlistQueue;
      if (!queue || nextIndex < 0 || nextIndex >= queue.length) return;
      const entry = queue[nextIndex];
      try {
        // Report stop for the previous episode before switching
        const v = videoRef.current;
        if (v) {
          void embyApi
            .reportStopped({
              itemId: activeItemId,
              mediaSourceId: activeMediaSourceId,
              playSessionId: activePlaySessionId,
              positionTicks: Math.floor(v.currentTime * 10_000_000),
            })
            .catch(() => undefined);
        }

        showHud(`正在切换：${entry.title}`, 2000);
        setEpisodeDrawerOpen(false);
        const info = await embyApi.getPlaybackInfo({
          itemId: entry.itemId,
          mediaSourceId: entry.mediaSourceId,
          audioStreamIndex: entry.audioStreamIndex,
          subtitleStreamIndex: entry.subtitleStreamIndex,
          startTimeTicks: entry.startPositionTicks,
        });
        const nextMediaSourceId = info.mediaSource.id || entry.mediaSourceId || "";
        const nextUrl = buildMobilePlayableUrl(info.streamUrl);
        const nextSubs = collectMobileSubtitles(info, entry.itemId, nextMediaSourceId);
        const nextSubIdx = pickPreferredSubtitleIndex(
          nextSubs,
          settings.player.preferredSubLang,
          entry.subtitleStreamIndex ?? info.mediaSource.defaultSubtitleStreamIndex,
        );

        pendingStartPosRef.current = (entry.startPositionTicks ?? 0) / 10_000_000;
        initialSeekDoneRef.current = false;
        watchedMarkedItemRef.current = null;
        setPlaylistIndex(nextIndex);
        setActiveItemId(entry.itemId);
        setActiveMediaSourceId(nextMediaSourceId);
        setActivePlaySessionId(info.playSessionId);
        setTitle(entry.title);
        setSubTitle(entry.subTitle);
        setCurrentTime(pendingStartPosRef.current);
        setDuration(0);
        setStreamUrl(nextUrl);
        setSubtitleTracks(nextSubs);
        setActiveSubtitleIndex(nextSubIdx);
        setErrorMessage(null);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "切换剧集失败");
      }
    },
    [
      activeItemId,
      activeMediaSourceId,
      activePlaySessionId,
      session.playlistQueue,
      settings.player.preferredSubLang,
      showHud,
    ],
  );

  // Load & parse active subtitle track
  useEffect(() => {
    if (activeSubtitleIndex === null) {
      setSubtitleCues([]);
      return;
    }
    const track = subtitleTracks.find((t) => t.streamIndex === activeSubtitleIndex);
    if (!track || !track.url) {
      setSubtitleCues([]);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(track.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!cancelled) {
          setSubtitleCues(parseSubtitleText(text));
        }
      } catch {
        if (!cancelled) {
          setSubtitleCues([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeSubtitleIndex, subtitleTracks]);

  // Auto-match Danmaku via Rust danmaku engine
  useEffect(() => {
    let cancelled = false;
    setDanmakuComments([]);
    setDanmakuStatus("匹配弹幕中...");

    void (async () => {
      try {
        const res = await danmakuApi.autoMatch({
          fileName: subTitle ? `${title} ${subTitle}` : title,
          title,
          seriesName: title,
          durationSeconds: duration > 0 ? Math.round(duration) : undefined,
          generateAssForMpv: false,
        });
        if (cancelled) return;
        if (res.matched && res.comments.length > 0) {
          const sorted = [...res.comments].sort((a, b) => a.timeSeconds - b.timeSeconds);
          setDanmakuComments(sorted);
          setDanmakuStatus(`已加载 ${sorted.length} 条`);
        } else {
          setDanmakuComments([]);
          setDanmakuStatus("未匹配到弹幕");
        }
      } catch {
        if (!cancelled) {
          setDanmakuComments([]);
          setDanmakuStatus("弹幕加载失败");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeItemId, session.year, subTitle, title]);

  // Fetch Intro / Outro / Recap segments from Emby/Jellyfin markers & public DBs.
  // Re-queries once real `duration` becomes known so AniSkip / chapter length matching stays accurate.
  const durationReadySec = duration > 10 ? Math.round(duration) : 0;
  useEffect(() => {
    setMediaSegments([]);
    setDismissedSegmentKeys({});
    autoSkippedSegmentKeysRef.current.clear();

    if (!activeItemId || !skipFeatureEnabled) return undefined;

    let cancelled = false;
    void embyApi
      .getMediaSegments({
        itemId: activeItemId,
        durationSeconds: durationReadySec > 10 ? durationReadySec : undefined,
        useOnlineDb: skipUseOnlineDb,
      })
      .then((res) => {
        if (!cancelled && res && Array.isArray(res.segments)) {
          setMediaSegments(res.segments);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMediaSegments([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeItemId, durationReadySec, skipFeatureEnabled, skipUseOnlineDb]);

  const activeMediaSegment = useMemo(() => {
    if (!skipFeatureEnabled || mediaSegments.length === 0) return null;
    const seg = findActiveMediaSegment(mediaSegments, subtitleTime);
    if (!seg) return null;
    const mode =
      seg.kind === "outro" || seg.kind === "preview"
        ? skipOutroMode
        : skipIntroMode;
    if (mode === "off") return null;
    return seg;
  }, [
    mediaSegments,
    skipFeatureEnabled,
    skipIntroMode,
    skipOutroMode,
    subtitleTime,
  ]);

  const executeSkipSegment = useCallback(
    (seg: MediaSegment, isAuto: boolean) => {
      const segKey = `${activeItemId}:${seg.kind}:${Math.round(seg.startSeconds)}`;
      setDismissedSegmentKeys((prev) => ({ ...prev, [segKey]: true }));
      autoSkippedSegmentKeysRef.current.add(segKey);

      const v = videoRef.current;
      const safeDur = (v && Number.isFinite(v.duration) ? v.duration : 0) || duration;
      const queueLen = session.playlistQueue?.length ?? 0;
      const canJumpNextEp =
        seg.kind === "outro" &&
        queueLen > 1 &&
        playlistIndex < queueLen - 1 &&
        (safeDur <= 0 || seg.endSeconds >= safeDur - 8);

      const sourceTag = formatSegmentSourceLabel(seg.source);
      if (canJumpNextEp) {
        void switchEpisode(playlistIndex + 1);
        showHud(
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
      if (v) {
        setIsSeeking(true);
        v.currentTime = targetSec;
      }
      setCurrentTime(targetSec);
      showHud(
        isAuto
          ? `已自动跳过${seg.label} (${sourceTag})`
          : `已跳过${seg.label} → ${formatTime(targetSec)}`,
        2000,
      );
    },
    [activeItemId, duration, playlistIndex, session.playlistQueue?.length, showHud, switchEpisode],
  );

  // Trigger auto-skip once per segment when mode is `"auto"`
  useEffect(() => {
    if (!activeMediaSegment || !activeItemId || isScrubbingRef.current || paused) return;
    const mode =
      activeMediaSegment.kind === "outro" || activeMediaSegment.kind === "preview"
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
    paused,
    skipIntroMode,
    skipOutroMode,
  ]);

  // Report playing on item change & periodic progress every 10s (stable deps; no timer churn on volume drag)
  useEffect(() => {
    const startTicks = Math.floor((pendingStartPosRef.current || 0) * 10_000_000);
    void embyApi
      .reportPlaying({
        itemId: activeItemId,
        mediaSourceId: activeMediaSourceId,
        playSessionId: activePlaySessionId,
        positionTicks: startTicks,
        isPaused: false,
        volumeLevel: Math.round(volumeRef.current * 100),
        isMuted: mutedRef.current,
      })
      .catch(() => undefined);

    const timer = window.setInterval(() => {
      const v = videoRef.current;
      if (!v) return;
      void embyApi
        .reportProgress({
          itemId: activeItemId,
          mediaSourceId: activeMediaSourceId,
          playSessionId: activePlaySessionId,
          positionTicks: Math.floor(v.currentTime * 10_000_000),
          isPaused: v.paused,
          volumeLevel: Math.round(volumeRef.current * 100),
          isMuted: v.muted,
          eventName: "TimeUpdate",
        })
        .catch(() => undefined);
    }, 10_000);

    return () => window.clearInterval(timer);
  }, [activeItemId, activeMediaSourceId, activePlaySessionId]);

  // Auto-mark item as watched on Emby once playback passes `settings.player.watchedThresholdPercent`
  useEffect(() => {
    if (
      !activeItemId ||
      duration <= 10 ||
      watchedMarkedItemRef.current === activeItemId
    ) {
      return;
    }
    const percent = (currentTime / duration) * 100;
    if (percent >= watchedThresholdPercent) {
      watchedMarkedItemRef.current = activeItemId;
      void embyApi.togglePlayed(activeItemId, true).catch(() => undefined);
    }
  }, [activeItemId, currentTime, duration, watchedThresholdPercent]);

  // External keyboard / mouse / presenter support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        seekBy(-seekBackwardSeconds);
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        seekBy(seekForwardSeconds);
      } else if (e.key.toLowerCase() === "s" && activeMediaSegment) {
        e.preventDefault();
        executeSkipSegment(activeMediaSegment, false);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.min(1, volumeRef.current + 0.1);
        setVolume(next);
        if (videoRef.current) videoRef.current.volume = next;
        void mobileMediaApi.setVolume(next).catch(() => undefined);
        showSideBar("volume");
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.max(0, volumeRef.current - 0.1);
        setVolume(next);
        if (videoRef.current) videoRef.current.volume = next;
        void mobileMediaApi.setVolume(next).catch(() => undefined);
        showSideBar("volume");
      } else if (e.key === "Escape") {
        e.preventDefault();
        handleExit();
      } else if (e.key === "0" || e.key.toLowerCase() === "r") {
        e.preventDefault();
        resetTransform();
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeMediaSegment,
    executeSkipSegment,
    handleExit,
    resetTransform,
    seekBackwardSeconds,
    seekBy,
    seekForwardSeconds,
    showSideBar,
    toggleMute,
    togglePlayPause,
  ]);

  useEffect(() => {
    resetOsdTimer();
    return () => {
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (sideBarTimerRef.current) window.clearTimeout(sideBarTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, [resetOsdTimer]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    g.moved = false;

    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (e.touches.length === 2) {
      g.mode = "pinch";
      g.pinchStartDist = getTouchDistance(e.touches[0], e.touches[1]);
      g.pinchStartAngle = getTouchAngle(e.touches[0], e.touches[1]);
      g.pinchStartScale = scale;
      g.pinchStartRotation = rotation;
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      g.mode = "none";
      g.startX = t.clientX;
      g.startY = t.clientY;
      g.startTime = videoRef.current?.currentTime ?? currentTime;
      g.startBrightness = brightness;
      g.startVolume = volume;
      g.seekTarget = g.startTime;

      longPressTimerRef.current = window.setTimeout(() => {
        if (!gestureRef.current.moved && videoRef.current && !videoRef.current.paused) {
          savedSpeedRef.current = videoRef.current.playbackRate;
          videoRef.current.playbackRate = longPressSpeed;
          setLongPressActive(true);
        }
      }, 450);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;

    if (e.touches.length === 2 && g.mode === "pinch") {
      g.moved = true;
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const angle = getTouchAngle(e.touches[0], e.touches[1]);
      const nextScale = Math.max(0.5, Math.min(3, g.pinchStartScale * (dist / (g.pinchStartDist || 1))));
      const nextRot = g.pinchStartRotation + (angle - g.pinchStartAngle);
      setScale(nextScale);
      setRotation(nextRot);
      showHud(`缩放 ${Math.round(nextScale * 100)}% · 旋转 ${Math.round(nextRot)}°`, 800);
      return;
    }

    if (e.touches.length !== 1 || longPressActive) return;

    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;

    if (g.mode === "none") {
      if (Math.hypot(dx, dy) < 14) return;
      g.moved = true;
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (Math.abs(dx) > Math.abs(dy)) {
        g.mode = "seek";
        isScrubbingRef.current = true;
      } else if (g.startX < width * 0.5) {
        g.mode = "brightness";
      } else {
        g.mode = "volume";
      }
    }

    if (g.mode === "seek") {
      const deltaSec = (dx / width) * 180;
      const maxDur = videoRef.current?.duration || duration || 0;
      g.seekTarget = Math.max(0, Math.min(maxDur, g.startTime + deltaSec));
      setScrubPreviewTime(g.seekTarget);
      showHud(
        `${deltaSec >= 0 ? "快进" : "快退"} ${formatTime(g.seekTarget)} / ${formatTime(maxDur)}`,
        800,
      );
    } else if (g.mode === "brightness") {
      const delta = -dy / (height * 0.65);
      const nextB = Math.max(0.05, Math.min(1, g.startBrightness + delta));
      setBrightness(nextB);
      showSideBar("brightness");
      const now = Date.now();
      if (now - lastHwUpdateRef.current > 35) {
        lastHwUpdateRef.current = now;
        void mobileMediaApi.setBrightness(nextB).catch(() => undefined);
      }
    } else if (g.mode === "volume") {
      const delta = -dy / (height * 0.65);
      const nextV = Math.max(0, Math.min(1, g.startVolume + delta));
      setVolume(nextV);
      if (videoRef.current) videoRef.current.volume = nextV;
      showSideBar("volume");
      const now = Date.now();
      if (now - lastHwUpdateRef.current > 35) {
        lastHwUpdateRef.current = now;
        void mobileMediaApi.setVolume(nextV).catch(() => undefined);
      }
    }
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (longPressActive) {
      if (videoRef.current) {
        videoRef.current.playbackRate = savedSpeedRef.current;
      }
      setLongPressActive(false);
      g.mode = "none";
      return;
    }

    if (g.mode === "seek" && videoRef.current) {
      setIsSeeking(true);
      videoRef.current.currentTime = g.seekTarget;
      setCurrentTime(g.seekTarget);
      setScrubPreviewTime(null);
      isScrubbingRef.current = false;
      g.mode = "none";
      return;
    }

    if (!g.moved && g.mode === "none") {
      const now = Date.now();
      const tapX = g.startX;
      const width = window.innerWidth || 1;
      if (now - lastTapRef.current.time < 280) {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = { time: 0, x: 0 };
        const ratio = tapX / width;
        if (ratio < 0.1) {
          seekBy(-seekBackwardSeconds);
        } else if (ratio > 0.9) {
          seekBy(seekForwardSeconds);
        } else {
          togglePlayPause();
        }
      } else {
        lastTapRef.current = { time: now, x: tapX };
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          if (osdVisible) {
            setOsdVisible(false);
            setSpeedMenuOpen(false);
            setSubtitleMenuOpen(false);
          } else {
            resetOsdTimer();
          }
        }, 240);
      }
    }

    g.mode = "none";
  };

  const hasPlaylist = Boolean(session.playlistQueue && session.playlistQueue.length > 1);
  const canPrev = hasPlaylist && playlistIndex > 0;
  const canNext = Boolean(session.playlistQueue && playlistIndex < session.playlistQueue.length - 1);
  const displayedTime = scrubPreviewTime ?? currentTime;

  const activeSegmentKey = activeMediaSegment
    ? `${activeItemId}:${activeMediaSegment.kind}:${Math.round(activeMediaSegment.startSeconds)}`
    : "";
  const showSkipSegmentPill = Boolean(
    activeMediaSegment &&
      !errorMessage &&
      !dismissedSegmentKeys[activeSegmentKey] &&
      ((activeMediaSegment.kind === "outro" || activeMediaSegment.kind === "preview"
        ? skipOutroMode
        : skipIntroMode) === "prompt"),
  );
  const skipOutroWillJumpNext = Boolean(
    activeMediaSegment &&
      activeMediaSegment.kind === "outro" &&
      canNext &&
      (duration <= 0 || activeMediaSegment.endSeconds >= duration - 8),
  );
  const fitClass =
    fitMode === "cover"
      ? "object-cover"
      : fitMode === "fill"
        ? "object-fill"
        : "object-contain";

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black text-white select-none touch-none"
      style={{
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
      onContextMenu={(e) => e.preventDefault()}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* HTML5 Video Element */}
      <video
        ref={videoRef}
        src={streamUrl}
        playsInline
        autoPlay
        className={cn("h-full w-full transition-transform duration-75", fitClass)}
        style={
          Math.abs(scale - 1) > 0.01 || Math.abs(rotation) > 0.5
            ? { transform: `scale(${scale}) rotate(${rotation}deg)` }
            : undefined
        }
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration)) setDuration(v.duration);
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            setVideoSize({ w: v.videoWidth, h: v.videoHeight });
          }
          if (!initialSeekDoneRef.current && pendingStartPosRef.current > 1) {
            v.currentTime = pendingStartPosRef.current;
            initialSeekDoneRef.current = true;
          }
          v.playbackRate = speed;
          tryAutoPlay(v);
        }}
        onCanPlay={(e) => {
          setBuffering(false);
          tryAutoPlay(e.currentTarget);
        }}
        onWaiting={() => setBuffering(true)}
        onSeeking={() => setIsSeeking(true)}
        onSeeked={(e) => {
          const actual = e.currentTarget.currentTime;
          setIsSeeking(false);
          setCurrentTime(actual);
          setSubtitleTime(actual);
        }}
        onTimeUpdate={(e) => {
          if (!isScrubbingRef.current && !e.currentTarget.seeking) {
            const actual = e.currentTarget.currentTime;
            setCurrentTime(actual);
            setSubtitleTime(actual);
          }
        }}
        onPlay={() => setPaused(false)}
        onPlaying={() => {
          setPaused(false);
          setBuffering(false);
        }}
        onPause={() => setPaused(true)}
        onEnded={() => {
          setPaused(true);
          if (canNext) {
            void switchEpisode(playlistIndex + 1);
          }
        }}
        onError={() => {
          setBuffering(false);
          setErrorMessage("当前视频流无法在移动端 WebView 内直接解码，请检查 Emby 转码设置或片源编码。");
        }}
      />

      {/* Shared High-FPS Canvas Danmaku Layer (100% synced with desktop `settings.danmaku`) */}
      <PlayerDanmakuCanvas
        comments={danmakuComments}
        settings={effectiveDanmakuSettings}
        positionSeconds={currentTime}
        paused={paused}
        suspended={scrubPreviewTime !== null || isSeeking}
        buffering={buffering}
        playbackSpeed={longPressActive ? longPressSpeed : speed}
      />

      {/* Styled ASS / VTT / SRT Subtitle Overlay locked to the exact rendered video frame */}
      {!isSeeking && scrubPreviewTime === null && (() => {
        const effectiveSubTime = subtitleTime + subtitleOffsetSec;
        const activeCues = getActiveSubtitleCues(subtitleCues, effectiveSubTime);
        if (activeCues.length === 0) return null;
        const subSettings = settings.subtitle;
        const defaultColor = argbHexToCss(subSettings.primaryColor, "#FFFFFF");
        const defaultOutlineColor = argbHexToCss(subSettings.outlineColor, "rgba(0,0,0,0.92)");
        const defaultScale = subSettings.scale || 1;
        const defaultFontRatio = Math.max(0.028, Math.min(0.068, (subSettings.fontSize / 55) * 0.044));

        const positionedCues: { cue: SubtitleCue; xRatio: number; yRatio: number }[] = [];
        const bottomCues: SubtitleCue[] = [];
        const middleCues: SubtitleCue[] = [];
        const topCues: SubtitleCue[] = [];

        for (const cue of activeCues) {
          const pos = resolveCuePosition(cue, effectiveSubTime);
          if (pos) {
            positionedCues.push({ cue, xRatio: pos.xRatio, yRatio: pos.yRatio });
          } else if (cue.style.alignment >= 7) {
            topCues.push(cue);
          } else if (cue.style.alignment >= 4) {
            middleCues.push(cue);
          } else {
            bottomCues.push(cue);
          }
        }

        const renderCueSpan = (cue: SubtitleCue, key: string, positioned = false) => {
          const s = cue.style;
          const isAss = Boolean(s.isAss);
          const fontPx = Math.max(
            12,
            Math.min(
              56,
              Math.round(
                videoRect.height *
                  (s.fontSizeRatio ?? defaultFontRatio) *
                  (isAss ? 1 : defaultScale),
              ),
            ),
          );
          const fillColor = s.color || defaultColor;
          const outlineColor = s.outlineColor || defaultOutlineColor;
          const o = s.outlinePx ?? Math.max(1, Math.min(4, subSettings.outlineSize || 2));
          const textAlign: React.CSSProperties["textAlign"] =
            s.alignment === 1 || s.alignment === 4 || s.alignment === 7
              ? "left"
              : s.alignment === 3 || s.alignment === 6 || s.alignment === 9
                ? "right"
                : "center";
          const marginStyle: React.CSSProperties = !positioned
            ? {
                marginLeft: s.marginLRatio ? `${s.marginLRatio * 100}%` : undefined,
                marginRight: s.marginRRatio ? `${s.marginRRatio * 100}%` : undefined,
                marginBottom:
                  s.alignment <= 3 && s.marginVRatio && s.marginVRatio > 0.08
                    ? `${Math.min(75, s.marginVRatio * 100)}%`
                    : undefined,
                marginTop:
                  s.alignment >= 7 && s.marginVRatio && s.marginVRatio > 0.08
                    ? `${Math.min(75, s.marginVRatio * 100)}%`
                    : undefined,
              }
            : {};
          const sharedFontStyle: React.CSSProperties = {
            fontFamily: s.fontFamily
              ? `"${s.fontFamily}", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`
              : `"${subSettings.fontFamily}", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
            fontSize: `${fontPx}px`,
            fontWeight: (s.bold ?? subSettings.bold) ? 700 : 600,
            fontStyle: s.italic ? "italic" : "normal",
            textAlign,
            WebkitFontSmoothing: "antialiased",
          };
          return (
            <div
              key={key}
              data-no-i18n="true"
              className={cn(
                "relative inline-block leading-snug",
                positioned ? "whitespace-pre" : "max-w-[94%] whitespace-pre-line",
              )}
              style={{ ...marginStyle, ...sharedFontStyle }}
            >
              {/* Clean vector stroke underlay avoids WebKit subpixel color-fringing on rotated text */}
              {o > 0 && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 select-none"
                  style={{
                    color: outlineColor,
                    WebkitTextStroke: `${(o * 2).toFixed(1)}px ${outlineColor}`,
                    strokeLinejoin: "round",
                  }}
                >
                  {cue.text}
                </span>
              )}
              <span className="relative" style={{ color: fillColor }}>
                {cue.text}
              </span>
            </div>
          );
        };

        return (
          <div
            data-no-i18n="true"
            className="pointer-events-none fixed z-[18] overflow-hidden"
            style={{
              left: `${videoRect.left}px`,
              top: `${videoRect.top}px`,
              width: `${videoRect.width}px`,
              height: `${videoRect.height}px`,
              transform:
                Math.abs(scale - 1) > 0.01 || Math.abs(rotation) > 0.5
                  ? `scale(${scale}) rotate(${rotation}deg)`
                  : undefined,
            }}
          >
            {topCues.length > 0 && (
              <div className="absolute inset-x-3 top-[4%] flex flex-col items-center gap-0.5">
                {topCues.map((c, idx) => renderCueSpan(c, `top-${idx}`))}
              </div>
            )}
            {middleCues.length > 0 && (
              <div className="absolute inset-x-3 top-1/2 flex -translate-y-1/2 flex-col items-center gap-0.5">
                {middleCues.map((c, idx) => renderCueSpan(c, `mid-${idx}`))}
              </div>
            )}
            {bottomCues.length > 0 && (
              <div className="absolute inset-x-3 bottom-[4%] flex flex-col items-center gap-0.5">
                {bottomCues.map((c, idx) => renderCueSpan(c, `bot-${idx}`))}
              </div>
            )}
            {positionedCues.map(({ cue, xRatio, yRatio }, idx) => {
              const anchor = getAssAnchorTranslate(cue.style.alignment);
              const rot = cue.style.rotateZDeg ? ` rotate(${-cue.style.rotateZDeg}deg)` : "";
              return (
                <div
                  key={`pos-${idx}`}
                  className="absolute"
                  style={{
                    left: `${xRatio * 100}%`,
                    top: `${yRatio * 100}%`,
                    transform: `${anchor}${rot}`,
                    transformOrigin: "center center",
                    backfaceVisibility: "hidden",
                    WebkitBackfaceVisibility: "hidden",
                  }}
                >
                  {renderCueSpan(cue, `pos-inner-${idx}`, true)}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Long-Press Speed Boost Pill */}
      {longPressActive && (
        <div className="pointer-events-none fixed top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/75 px-4 py-1.5 text-sm font-medium text-white backdrop-blur-md">
          <FastForward className="h-4 w-4 text-sky-400" />
          <span>{longPressSpeed.toFixed(1)}x 倍速播放中</span>
        </div>
      )}

      {/* Floating Skip Intro / Outro / Recap Pill (stays visible & clickable even when OSD auto-hides) */}
      {showSkipSegmentPill && activeMediaSegment && (
        <div
          data-osd-interactive="true"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className={cn(
            "fixed right-5 z-30 flex items-center overflow-hidden rounded-full border border-white/20 bg-[#12161C]/90 shadow-[0_10px_32px_rgba(0,0,0,0.62)] backdrop-blur-xl transition-all duration-200",
            osdVisible
              ? "bottom-[calc(7.75rem+env(safe-area-inset-bottom))]"
              : "bottom-[calc(2rem+env(safe-area-inset-bottom))]",
          )}
        >
          <button
            type="button"
            onClick={() => executeSkipSegment(activeMediaSegment, false)}
            className="flex h-10 items-center gap-2 pl-4 pr-3.5 text-[13.5px] font-semibold text-[#F5F7FA] active:bg-white/15"
          >
            <SkipForward className="h-4 w-4 fill-current text-[#F5B82E]" />
            <span>
              {skipOutroWillJumpNext
                ? "跳过片尾 · 下一集"
                : `跳过${activeMediaSegment.label}`}
            </span>
          </button>
          <button
            type="button"
            aria-label="忽略此次跳过提示"
            onClick={() =>
              setDismissedSegmentKeys((prev) => ({
                ...prev,
                [activeSegmentKey]: true,
              }))
            }
            className="grid h-10 w-9 place-items-center border-l border-white/12 text-white/65 active:bg-white/15 active:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Left Vertical Brightness Bar */}
      {sideBarOverlay === "brightness" && (
        <div className="pointer-events-none fixed top-1/2 left-5 z-30 flex -translate-y-1/2 flex-col items-center gap-2.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-3.5 shadow-2xl backdrop-blur-xl">
          <Sun className="h-4 w-4 text-amber-300" />
          <div className="relative h-32 w-1.5 overflow-hidden rounded-full bg-white/20">
            <div
              className="absolute inset-x-0 bottom-0 rounded-full bg-amber-300 transition-[height] duration-75"
              style={{ height: `${Math.round(brightness * 100)}%` }}
            />
          </div>
          <span className="font-mono text-[11px] font-semibold text-white/90">
            {Math.round(brightness * 100)}%
          </span>
        </div>
      )}

      {/* Right Vertical Volume Bar */}
      {sideBarOverlay === "volume" && (
        <div className="pointer-events-none fixed top-1/2 right-5 z-30 flex -translate-y-1/2 flex-col items-center gap-2.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-3.5 shadow-2xl backdrop-blur-xl">
          {muted || volume <= 0.01 ? (
            <VolumeX className="h-4 w-4 text-white/65" />
          ) : (
            <Volume2 className="h-4 w-4 text-sky-300" />
          )}
          <div className="relative h-32 w-1.5 overflow-hidden rounded-full bg-white/20">
            <div
              className="absolute inset-x-0 bottom-0 rounded-full bg-sky-300 transition-[height] duration-75"
              style={{ height: `${Math.round((muted ? 0 : volume) * 100)}%` }}
            />
          </div>
          <span className="font-mono text-[11px] font-semibold text-white/90">
            {Math.round((muted ? 0 : volume) * 100)}%
          </span>
        </div>
      )}

      {/* Gesture HUD */}
      {hudText && !longPressActive && (
        <div className="pointer-events-none fixed top-1/2 left-1/2 z-30 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-2xl bg-black/75 px-5 py-3 text-base font-semibold text-white shadow-xl backdrop-blur-md">
          <span>{hudText}</span>
        </div>
      )}

      {/* Stats Info Card */}
      {statsVisible && (
        <div
          data-osd-interactive="true"
          className="fixed top-[calc(4.5rem+env(safe-area-inset-top))] left-5 z-30 w-64 rounded-2xl border border-white/15 bg-[#0D131C]/85 p-3.5 text-xs text-white/85 shadow-2xl backdrop-blur-xl"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between font-semibold text-white">
            <span>媒体播放信息</span>
            <button
              type="button"
              onClick={() => setStatsVisible(false)}
              className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1 font-mono text-[11px] text-white/75">
            <div>内核：移动端 WebView (HLS/fMP4)</div>
            <div>分辨率：{videoSize.w > 0 ? `${videoSize.w} × ${videoSize.h}` : "检测中"}</div>
            <div>倍速：{speed}x</div>
            <div>画面：{FIT_MODE_LABELS[fitMode]} ({Math.round(scale * 100)}%)</div>
            <div>进度：{formatTime(currentTime)} / {formatTime(duration)}</div>
          </div>
        </div>
      )}

      {/* Episode Drawer */}
      {episodeDrawerOpen && session.playlistQueue && (
        <div
          data-osd-interactive="true"
          className="fixed inset-y-0 right-0 z-40 flex w-80 max-w-[82vw] flex-col border-l border-white/12 bg-[#0D131C]/95 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-xl"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 pb-3">
            <span className="text-sm font-semibold text-white">
              选集 ({playlistIndex + 1}/{session.playlistQueue.length})
            </span>
            <button
              type="button"
              onClick={() => setEpisodeDrawerOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
            {session.playlistQueue.map((ep, idx) => {
              const active = idx === playlistIndex;
              return (
                <button
                  key={ep.itemId}
                  type="button"
                  onClick={() => void switchEpisode(idx)}
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3.5 py-2.5 text-left transition",
                    active
                      ? "border-white/25 bg-white/15 text-white"
                      : "border-transparent bg-white/[0.04] text-white/80 active:bg-white/10",
                  )}
                >
                  <span className="truncate text-[13px] font-medium" data-no-i18n="true">{ep.title}</span>
                  {ep.subTitle && (
                    <span className="mt-0.5 truncate text-[11px] text-white/55" data-no-i18n="true">{ep.subTitle}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Error Overlay */}
      {errorMessage && (
        <div
          data-osd-interactive="true"
          className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black/85 p-6 text-center backdrop-blur-md"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <p className="max-w-md text-base text-white/90">{errorMessage}</p>
          <button
            type="button"
            onClick={handleExit}
            className="rounded-full bg-white px-6 py-2 text-sm font-semibold text-black"
          >
            返回
          </button>
        </div>
      )}

      {/* Top & Bottom OSD Overlay */}
      <div
        className={cn(
          "pointer-events-none fixed inset-0 z-20 flex flex-col justify-between transition-opacity duration-200",
          osdVisible ? "opacity-100" : "opacity-0",
        )}
      >
        {/* Top Bar */}
        <div
          data-osd-interactive="true"
          className={cn(
            "flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-6",
            osdVisible && "pointer-events-auto",
          )}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={handleExit}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-md active:bg-white/25"
              aria-label="返回"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0" data-no-i18n="true">
              <div className="truncate text-[16px] font-semibold text-white">{title}</div>
              {subTitle && <div className="truncate text-[12px] text-white/65">{subTitle}</div>}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(Math.abs(scale - 1) > 0.02 || Math.abs(rotation) > 1 || fitMode !== "contain") && (
              <button
                type="button"
                onClick={resetTransform}
                className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md active:bg-white/25"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原画面
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setStatsVisible((prev) => !prev);
                resetOsdTimer();
              }}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition",
                statsVisible ? "bg-white text-black" : "bg-white/12 text-white active:bg-white/25",
              )}
              aria-label="媒体信息"
            >
              <Info className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Bottom Bar */}
        <div
          data-osd-interactive="true"
          className={cn(
            "bg-gradient-to-t from-black/85 via-black/45 to-transparent px-5 pt-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))]",
            osdVisible && "pointer-events-auto",
          )}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          {/* Scrubber */}
          <div className="mb-3 flex items-center gap-3">
            <span className="w-12 text-right font-mono text-xs text-white/80">
              {formatTime(displayedTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={Math.min(displayedTime, duration || 100)}
              onPointerDown={() => {
                isScrubbingRef.current = true;
              }}
              onTouchStart={() => {
                isScrubbingRef.current = true;
              }}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (!isScrubbingRef.current) {
                  isScrubbingRef.current = true;
                }
                setScrubPreviewTime(next);
                resetOsdTimer();
              }}
              onPointerUp={(e) => {
                if (!isScrubbingRef.current) return;
                const next = Number(e.currentTarget.value);
                setScrubPreviewTime(null);
                setCurrentTime(next);
                if (videoRef.current) {
                  setIsSeeking(true);
                  videoRef.current.currentTime = next;
                }
                isScrubbingRef.current = false;
                resetOsdTimer();
              }}
              onTouchEnd={(e) => {
                if (!isScrubbingRef.current) return;
                const next = Number(e.currentTarget.value);
                setScrubPreviewTime(null);
                setCurrentTime(next);
                if (videoRef.current) {
                  setIsSeeking(true);
                  videoRef.current.currentTime = next;
                }
                isScrubbingRef.current = false;
                resetOsdTimer();
              }}
              className="h-1.5 flex-1 cursor-pointer accent-white"
            />
            <span className="w-12 font-mono text-xs text-white/80">
              {formatTime(duration)}
            </span>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-between gap-2">
            {/* Left Playback Controls */}
            <div className="flex items-center gap-2">
              {canPrev && (
                <button
                  type="button"
                  onClick={() => void switchEpisode(playlistIndex - 1)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white active:bg-white/25"
                  aria-label="上一集"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => seekBy(-seekBackwardSeconds)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/25"
                aria-label={`快退 ${seekBackwardSeconds} 秒`}
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={togglePlayPause}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black active:scale-95"
                aria-label={paused ? "播放" : "暂停"}
              >
                {paused ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5 fill-current" />}
              </button>
              <button
                type="button"
                onClick={() => seekBy(seekForwardSeconds)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/25"
                aria-label={`快进 ${seekForwardSeconds} 秒`}
              >
                <RotateCw className="h-4 w-4" />
              </button>
              {canNext && (
                <button
                  type="button"
                  onClick={() => void switchEpisode(playlistIndex + 1)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white active:bg-white/25"
                  aria-label="下一集"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={toggleMute}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/25"
                aria-label={muted ? "取消静音" : "静音"}
              >
                {muted ? <VolumeX className="h-4 w-4 text-white/60" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>

            {/* Right Utility Controls (Danmaku, Subtitles, Fit Mode, Speed, Episodes) */}
            <div className="relative flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDanmakuEnabled((prev) => {
                    const next = !prev;
                    showHud(next ? `弹幕已开启（${danmakuStatus}）` : "弹幕已关闭");
                    return next;
                  });
                  resetOsdTimer();
                }}
                className={cn(
                  "flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium backdrop-blur-md transition",
                  danmakuEnabled
                    ? "bg-white text-black"
                    : "bg-white/12 text-white/80 active:bg-white/25",
                )}
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>弹幕</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubtitleMenuOpen((prev) => !prev);
                  setSpeedMenuOpen(false);
                  resetOsdTimer();
                }}
                className={cn(
                  "flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium backdrop-blur-md transition",
                  activeSubtitleIndex !== null
                    ? "bg-white/25 text-white"
                    : "bg-white/12 text-white/80 active:bg-white/25",
                )}
              >
                <Subtitles className="h-3.5 w-3.5" />
                <span>字幕</span>
              </button>

              <button
                type="button"
                onClick={cycleFitMode}
                className="flex items-center gap-1 rounded-full bg-white/12 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md active:bg-white/25"
              >
                <Scaling className="h-3.5 w-3.5" />
                <span>{FIT_MODE_LABELS[fitMode]}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSpeedMenuOpen((prev) => !prev);
                  setSubtitleMenuOpen(false);
                  resetOsdTimer();
                }}
                className="rounded-full bg-white/12 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-md active:bg-white/25"
              >
                {speed}x
              </button>

              {hasPlaylist && (
                <button
                  type="button"
                  onClick={() => {
                    setEpisodeDrawerOpen(true);
                    setSpeedMenuOpen(false);
                    setSubtitleMenuOpen(false);
                  }}
                  className="flex items-center gap-1 rounded-full bg-white/12 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md active:bg-white/25"
                >
                  <ListVideo className="h-3.5 w-3.5" />
                  <span>选集</span>
                </button>
              )}

              {subtitleMenuOpen && (
                <div className="absolute right-0 bottom-12 max-h-72 w-60 overflow-y-auto rounded-2xl border border-white/15 bg-[#121821]/95 p-1.5 shadow-2xl backdrop-blur-xl">
                  {/* Subtitle Timing Offset Fine-Tuning */}
                  <div className="mb-1.5 flex items-center justify-between gap-1 rounded-xl bg-white/[0.06] px-2.5 py-1.5 text-[11px] text-white/80">
                    <span className="shrink-0">时间偏移</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSubtitleOffsetSec((prev) => Number((prev - 0.5).toFixed(1)))}
                        className="rounded-md bg-white/12 px-1.5 py-0.5 font-mono text-white active:bg-white/25"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubtitleOffsetSec(0)}
                        className="min-w-[40px] rounded-md px-1 py-0.5 text-center font-mono text-white/90 active:bg-white/15"
                      >
                        {subtitleOffsetSec > 0 ? `+${subtitleOffsetSec.toFixed(1)}s` : `${subtitleOffsetSec.toFixed(1)}s`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubtitleOffsetSec((prev) => Number((prev + 0.5).toFixed(1)))}
                        className="rounded-md bg-white/12 px-1.5 py-0.5 font-mono text-white active:bg-white/25"
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubtitleIndex(null);
                      setSubtitleMenuOpen(false);
                      showHud("字幕已关闭");
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-left text-xs font-medium",
                      activeSubtitleIndex === null
                        ? "bg-white text-black"
                        : "text-white/85 active:bg-white/15",
                    )}
                  >
                    <span>关闭字幕</span>
                  </button>
                  {subtitleTracks.length === 0 ? (
                    <div className="px-3.5 py-2 text-[11px] text-white/50">
                      当前视频无可用文本字幕轨
                    </div>
                  ) : (
                    subtitleTracks.map((track) => (
                      <button
                        key={track.streamIndex}
                        type="button"
                        onClick={() => {
                          setActiveSubtitleIndex(track.streamIndex);
                          setSubtitleMenuOpen(false);
                          showHud(`字幕：${track.title}`);
                        }}
                        className={cn(
                          "mt-0.5 flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-left text-xs font-medium",
                          activeSubtitleIndex === track.streamIndex
                            ? "bg-white text-black"
                            : "text-white/85 active:bg-white/15",
                        )}
                      >
                        <span className="truncate">{track.title}</span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {speedMenuOpen && (
                <div className="absolute right-0 bottom-12 flex flex-col gap-1 rounded-2xl border border-white/15 bg-[#121821]/95 p-1.5 shadow-2xl backdrop-blur-xl">
                  {SPEED_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setSpeed(opt);
                        if (videoRef.current) videoRef.current.playbackRate = opt;
                        setSpeedMenuOpen(false);
                        showHud(`倍速 ${opt}x`);
                      }}
                      className={cn(
                        "rounded-xl px-4 py-1.5 text-xs font-medium",
                        opt === speed ? "bg-white text-black" : "text-white/85 active:bg-white/15",
                      )}
                    >
                      {opt}x
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
