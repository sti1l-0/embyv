import React, { useCallback, useEffect, useRef, useState } from "react";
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
import type { MobilePlayerSession } from "@/lib/mobilePlayerBus";
import {
  getActiveSubtitleCues,
  parseSubtitleText,
  type SubtitleCue,
} from "@/lib/mobileSubtitles";
import { cn } from "@/lib/format";
import type { DanmakuComment, ExternalSubtitleTrack } from "@/types";

interface MobileVideoPlayerProps {
  session: MobilePlayerSession;
  onExit: () => void;
}

type FitMode = "contain" | "cover" | "fill";

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const FIT_MODE_LABELS: Record<FitMode, string> = {
  contain: "适应",
  cover: "填充",
  fill: "拉伸",
};
const FIT_MODE_ORDER: FitMode[] = ["contain", "cover", "fill"];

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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const danmakuCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [streamUrl, setStreamUrl] = useState(session.streamUrl);
  const [title, setTitle] = useState(session.title);
  const [subTitle, setSubTitle] = useState(session.subTitle);
  const [activeItemId, setActiveItemId] = useState(session.itemId);
  const [activeMediaSourceId, setActiveMediaSourceId] = useState(session.mediaSourceId);
  const [activePlaySessionId, setActivePlaySessionId] = useState(session.playSessionId);
  const [playlistIndex, setPlaylistIndex] = useState(session.initialPlaylistIndex ?? 0);

  // Subtitles state
  const [subtitleTracks, setSubtitleTracks] = useState<ExternalSubtitleTrack[]>(
    session.externalSubtitles ?? [],
  );
  const [activeSubtitleIndex, setActiveSubtitleIndex] = useState<number | null>(() => {
    if (session.defaultSubtitleIndex != null) return session.defaultSubtitleIndex;
    return session.externalSubtitles?.[0]?.streamIndex ?? null;
  });
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);

  // Danmaku state
  const [danmakuEnabled, setDanmakuEnabled] = useState(true);
  const [danmakuComments, setDanmakuComments] = useState<DanmakuComment[]>([]);
  const [danmakuStatus, setDanmakuStatus] = useState<string>("匹配中...");

  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(session.startPositionSec || 0);
  const [duration, setDuration] = useState(session.durationSec || 0);
  const [videoSize, setVideoSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [brightness, setBrightness] = useState(1);
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [fitMode, setFitMode] = useState<FitMode>("contain");

  const [osdVisible, setOsdVisible] = useState(true);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [episodeDrawerOpen, setEpisodeDrawerOpen] = useState(false);
  const [statsVisible, setStatsVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hudText, setHudText] = useState<string | null>(null);
  const [longPressActive, setLongPressActive] = useState(false);

  const osdTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const savedSpeedRef = useRef<number>(1);
  const initialSeekDoneRef = useRef<boolean>(false);
  const lastHwUpdateRef = useRef<number>(0);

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

  const resetOsdTimer = useCallback(() => {
    setOsdVisible(true);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdVisible(false);
      setSpeedMenuOpen(false);
      setSubtitleMenuOpen(false);
    }, 3500);
  }, []);

  const togglePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => undefined);
      showHud("继续播放", 800);
    } else {
      v.pause();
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
    onExit();
  }, [activeItemId, activeMediaSourceId, activePlaySessionId, currentTime, onExit]);

  const switchEpisode = useCallback(
    async (nextIndex: number) => {
      const queue = session.playlistQueue;
      if (!queue || nextIndex < 0 || nextIndex >= queue.length) return;
      const entry = queue[nextIndex];
      try {
        showHud(`正在切换：${entry.title}`, 2000);
        setEpisodeDrawerOpen(false);
        const info = await embyApi.getPlaybackInfo({
          itemId: entry.itemId,
          mediaSourceId: entry.mediaSourceId,
          audioStreamIndex: entry.audioStreamIndex,
          subtitleStreamIndex: entry.subtitleStreamIndex,
          startTimeTicks: entry.startPositionTicks,
        });
        let nextUrl = info.streamUrl;
        try {
          const parsed = new URL(nextUrl);
          if (
            !/\.(m3u8|mp4|mov|m4v)$/i.test(parsed.pathname) &&
            /\/Videos\/[^/]+\/original\.[^/]+$/i.test(parsed.pathname)
          ) {
            parsed.pathname = parsed.pathname.replace(/\/original\.[^/]+$/i, "/master.m3u8");
            parsed.searchParams.set("VideoCodec", "h264,hevc");
            parsed.searchParams.set("AudioCodec", "aac,mp3");
            parsed.searchParams.set("SegmentContainer", "mp4");
            parsed.searchParams.set("TranscodingMaxAudioChannels", "2");
            nextUrl = parsed.toString();
          }
        } catch {
          // keep original URL
        }
        initialSeekDoneRef.current = false;
        setPlaylistIndex(nextIndex);
        setActiveItemId(entry.itemId);
        setActiveMediaSourceId(info.mediaSource.id);
        setActivePlaySessionId(info.playSessionId);
        setTitle(entry.title);
        setSubTitle(entry.subTitle);
        setStreamUrl(nextUrl);
        setSubtitleTracks(info.externalSubtitles);
        setActiveSubtitleIndex(info.externalSubtitles[0]?.streamIndex ?? null);
        setErrorMessage(null);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "切换剧集失败");
      }
    },
    [session.playlistQueue, showHud],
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

  // 60fps Canvas Danmaku renderer synced to video.currentTime
  useEffect(() => {
    const canvas = danmakuCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!danmakuEnabled || danmakuComments.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let rafId = 0;
    const SCROLL_DURATION = 9.0; // seconds across screen
    const FIXED_DURATION = 4.5; // top/bottom fixed duration

    const renderFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = window.innerWidth;
      const height = window.innerHeight;
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const v = videoRef.current;
      const t = v ? v.currentTime : currentTime;
      const fontSize = Math.max(16, Math.min(24, Math.round(height * 0.036)));
      const lineHeight = fontSize + 8;
      const maxScrollLanes = Math.max(4, Math.floor((height * 0.62) / lineHeight));

      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textBaseline = "top";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.82)";

      // Binary search for first comment that could still be visible
      const minTime = t - SCROLL_DURATION;
      let lo = 0;
      let hi = danmakuComments.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (danmakuComments[mid].timeSeconds < minTime) lo = mid + 1;
        else hi = mid;
      }

      let drawn = 0;
      const MAX_VISIBLE = 60;
      for (let i = lo; i < danmakuComments.length && drawn < MAX_VISIBLE; i++) {
        const c = danmakuComments[i];
        if (c.timeSeconds > t) break;
        const elapsed = t - c.timeSeconds;

        if (c.mode === "top" || c.mode === "bottom") {
          if (elapsed > FIXED_DURATION) continue;
          const textW = ctx.measureText(c.text).width;
          const x = (width - textW) / 2;
          const lane = i % 4;
          const y =
            c.mode === "top"
              ? 48 + lane * lineHeight
              : height - 110 - lane * lineHeight;
          ctx.fillStyle = c.colorHex || "#FFFFFF";
          ctx.strokeText(c.text, x, y);
          ctx.fillText(c.text, x, y);
          drawn++;
        } else {
          if (elapsed > SCROLL_DURATION) continue;
          const textW = ctx.measureText(c.text).width;
          const progress = elapsed / SCROLL_DURATION;
          const x = width - progress * (width + textW);
          const lane = i % maxScrollLanes;
          const y = 36 + lane * lineHeight;
          ctx.fillStyle = c.colorHex || "#FFFFFF";
          ctx.strokeText(c.text, x, y);
          ctx.fillText(c.text, x, y);
          drawn++;
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [currentTime, danmakuComments, danmakuEnabled]);

  // Report playing on mount & periodic progress every 10s
  useEffect(() => {
    const startTicks = Math.floor((session.startPositionSec || 0) * 10_000_000);
    void embyApi
      .reportPlaying({
        itemId: activeItemId,
        mediaSourceId: activeMediaSourceId,
        playSessionId: activePlaySessionId,
        positionTicks: startTicks,
        isPaused: false,
        volumeLevel: Math.round(volume * 100),
        isMuted: muted,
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
          volumeLevel: Math.round(v.volume * 100),
          isMuted: v.muted,
          eventName: "TimeUpdate",
        })
        .catch(() => undefined);
    }, 10_000);

    return () => window.clearInterval(timer);
  }, [activeItemId, activeMediaSourceId, activePlaySessionId, muted, session.startPositionSec, volume]);

  // External keyboard / mouse / presenter support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const v = videoRef.current;
        if (v) {
          const next = Math.min(1, v.volume + 0.1);
          v.volume = next;
          setVolume(next);
          showHud(`音量 ${Math.round(next * 100)}%`);
        }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const v = videoRef.current;
        if (v) {
          const next = Math.max(0, v.volume - 0.1);
          v.volume = next;
          setVolume(next);
          showHud(`音量 ${Math.round(next * 100)}%`);
        }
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
  }, [handleExit, resetTransform, seekBy, showHud, toggleMute, togglePlayPause]);

  useEffect(() => {
    resetOsdTimer();
    return () => {
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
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
          videoRef.current.playbackRate = 2.0;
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
      showHud(
        `${deltaSec >= 0 ? "快进" : "快退"} ${formatTime(g.seekTarget)} / ${formatTime(maxDur)}`,
        800,
      );
    } else if (g.mode === "brightness") {
      const delta = -dy / (height * 0.65);
      const nextB = Math.max(0.05, Math.min(1, g.startBrightness + delta));
      setBrightness(nextB);
      showHud(`系统亮度 ${Math.round(nextB * 100)}%`, 800);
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
      showHud(`系统音量 ${Math.round(nextV * 100)}%`, 800);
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
      videoRef.current.currentTime = g.seekTarget;
      setCurrentTime(g.seekTarget);
      g.mode = "none";
      return;
    }

    if (!g.moved && g.mode === "none") {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        togglePlayPause();
      } else {
        lastTapRef.current = now;
        if (osdVisible) {
          setOsdVisible(false);
          setSpeedMenuOpen(false);
        } else {
          resetOsdTimer();
        }
      }
    }

    g.mode = "none";
  };

  const hasPlaylist = Boolean(session.playlistQueue && session.playlistQueue.length > 1);
  const canPrev = hasPlaylist && playlistIndex > 0;
  const canNext = Boolean(session.playlistQueue && playlistIndex < session.playlistQueue.length - 1);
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
          if (!initialSeekDoneRef.current && session.startPositionSec > 1) {
            v.currentTime = session.startPositionSec;
            initialSeekDoneRef.current = true;
          }
          v.playbackRate = speed;
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onError={() => {
          setErrorMessage("当前视频流无法在移动端 WebView 内直接解码，请检查 Emby 转码设置或片源编码。");
        }}
      />

      {/* Canvas Danmaku Layer */}
      <canvas
        ref={danmakuCanvasRef}
        className="pointer-events-none fixed inset-0 z-[15] h-full w-full"
      />

      {/* Styled ASS / VTT / SRT Subtitle Overlay */}
      {(() => {
        const activeCues = getActiveSubtitleCues(subtitleCues, currentTime);
        if (activeCues.length === 0) return null;
        const vh = typeof window !== "undefined" ? window.innerHeight : 768;
        const bottomCues = activeCues.filter((c) => c.style.posXRatio == null && c.style.alignment <= 3);
        const middleCues = activeCues.filter((c) => c.style.posXRatio == null && c.style.alignment >= 4 && c.style.alignment <= 6);
        const topCues = activeCues.filter((c) => c.style.posXRatio == null && c.style.alignment >= 7);
        const posCues = activeCues.filter((c) => c.style.posXRatio != null);

        const renderCueSpan = (cue: SubtitleCue, key: string) => {
          const s = cue.style;
          const fontPx = Math.max(15, Math.min(38, Math.round(vh * (s.fontSizeRatio ?? 0.044))));
          const outlineColor = s.outlineColor || "rgba(0,0,0,0.92)";
          const o = s.outlinePx ?? 2;
          const textAlign: React.CSSProperties["textAlign"] =
            s.alignment === 1 || s.alignment === 4 || s.alignment === 7
              ? "left"
              : s.alignment === 3 || s.alignment === 6 || s.alignment === 9
                ? "right"
                : "center";
          return (
            <div
              key={key}
              className="max-w-[92vw] whitespace-pre-line leading-snug"
              style={{
                color: s.color || "#FFFFFF",
                fontFamily: s.fontFamily
                  ? `"${s.fontFamily}", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`
                  : '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
                fontSize: `${fontPx}px`,
                fontWeight: s.bold ? 700 : 600,
                fontStyle: s.italic ? "italic" : "normal",
                textAlign,
                textShadow: `${-o}px ${-o}px 0 ${outlineColor}, ${o}px ${-o}px 0 ${outlineColor}, ${-o}px ${o}px 0 ${outlineColor}, ${o}px ${o}px 0 ${outlineColor}, 0 2px 6px rgba(0,0,0,0.85)`,
              }}
            >
              {cue.text}
            </div>
          );
        };

        return (
          <>
            {topCues.length > 0 && (
              <div className="pointer-events-none fixed inset-x-6 top-[calc(2.5rem+env(safe-area-inset-top))] z-[18] flex flex-col items-center gap-1">
                {topCues.map((c, idx) => renderCueSpan(c, `top-${idx}`))}
              </div>
            )}
            {middleCues.length > 0 && (
              <div className="pointer-events-none fixed inset-x-6 top-1/2 z-[18] flex -translate-y-1/2 flex-col items-center gap-1">
                {middleCues.map((c, idx) => renderCueSpan(c, `mid-${idx}`))}
              </div>
            )}
            {bottomCues.length > 0 && (
              <div className="pointer-events-none fixed inset-x-6 bottom-[calc(4.2rem+env(safe-area-inset-bottom))] z-[18] flex flex-col items-center gap-1">
                {bottomCues.map((c, idx) => renderCueSpan(c, `bot-${idx}`))}
              </div>
            )}
            {posCues.map((c, idx) => (
              <div
                key={`pos-${idx}`}
                className="pointer-events-none fixed z-[18] -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${(c.style.posXRatio ?? 0.5) * 100}%`,
                  top: `${(c.style.posYRatio ?? 0.85) * 100}%`,
                }}
              >
                {renderCueSpan(c, `pos-inner-${idx}`)}
              </div>
            ))}
          </>
        );
      })()}

      {/* Long-Press 2x Speed Pill */}
      {longPressActive && (
        <div className="pointer-events-none fixed top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/75 px-4 py-1.5 text-sm font-medium text-white backdrop-blur-md">
          <FastForward className="h-4 w-4 text-sky-400" />
          <span>2.0x 倍速播放中</span>
        </div>
      )}

      {/* Gesture HUD */}
      {hudText && !longPressActive && (
        <div className="pointer-events-none fixed top-1/2 left-1/2 z-30 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-2xl bg-black/75 px-5 py-3 text-base font-semibold text-white shadow-xl backdrop-blur-md">
          {hudText.includes("亮度") && <Sun className="h-4 w-4 text-amber-300" />}
          {hudText.includes("音量") && <Volume2 className="h-4 w-4 text-sky-300" />}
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
                  <span className="truncate text-[13px] font-medium">{ep.title}</span>
                  {ep.subTitle && (
                    <span className="mt-0.5 truncate text-[11px] text-white/55">{ep.subTitle}</span>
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
            <div className="min-w-0">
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
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCurrentTime(next);
                if (videoRef.current) videoRef.current.currentTime = next;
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
                onClick={() => seekBy(-10)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/25"
                aria-label="快退 10 秒"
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
                onClick={() => seekBy(10)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/25"
                aria-label="快进 10 秒"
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
                <div className="absolute right-0 bottom-12 max-h-64 w-56 overflow-y-auto rounded-2xl border border-white/15 bg-[#121821]/95 p-1.5 shadow-2xl backdrop-blur-xl">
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
