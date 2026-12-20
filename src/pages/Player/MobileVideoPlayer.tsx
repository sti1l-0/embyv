import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  FastForward,
  Maximize,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sun,
  Volume2,
} from "lucide-react";
import { embyApi } from "@/services";
import type { MobilePlayerSession } from "@/lib/mobilePlayerBus";
import { cn } from "@/lib/format";

interface MobileVideoPlayerProps {
  session: MobilePlayerSession;
  onExit: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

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

  const [streamUrl, setStreamUrl] = useState(session.streamUrl);
  const [title, setTitle] = useState(session.title);
  const [subTitle, setSubTitle] = useState(session.subTitle);
  const [activeItemId, setActiveItemId] = useState(session.itemId);
  const [activeMediaSourceId, setActiveMediaSourceId] = useState(session.mediaSourceId);
  const [activePlaySessionId, setActivePlaySessionId] = useState(session.playSessionId);
  const [playlistIndex, setPlaylistIndex] = useState(session.initialPlaylistIndex ?? 0);

  const [paused, setPaused] = useState(false);
  const [currentTime, setCurrentTime] = useState(session.startPositionSec || 0);
  const [duration, setDuration] = useState(session.durationSec || 0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [brightness, setBrightness] = useState(1); // 0.25 .. 1.0 (software dim overlay)
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);

  const [osdVisible, setOsdVisible] = useState(true);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hudText, setHudText] = useState<string | null>(null);
  const [longPressActive, setLongPressActive] = useState(false);

  const osdTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const savedSpeedRef = useRef<number>(1);
  const initialSeekDoneRef = useRef<boolean>(false);

  // Touch gesture tracking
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

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const maxDur = Number.isFinite(v.duration) ? v.duration : duration;
      const next = Math.max(0, Math.min(maxDur || 0, v.currentTime + delta));
      v.currentTime = next;
      setCurrentTime(next);
      showHud(`${delta >= 0 ? "+" : ""}${delta}s · ${formatTime(next)}`);
    },
    [duration, showHud],
  );

  const resetTransform = useCallback(() => {
    setScale(1);
    setRotation(0);
    showHud("画面已还原");
  }, [showHud]);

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
        const info = await embyApi.getPlaybackInfo({
          itemId: entry.itemId,
          mediaSourceId: entry.mediaSourceId,
          audioStreamIndex: entry.audioStreamIndex,
          subtitleStreamIndex: entry.subtitleStreamIndex,
          startTimeTicks: entry.startPositionTicks,
        });
        const nextUrl = info.mediaSource.transcodingUrl || info.streamUrl;
        initialSeekDoneRef.current = false;
        setPlaylistIndex(nextIndex);
        setActiveItemId(entry.itemId);
        setActiveMediaSourceId(info.mediaSource.id);
        setActivePlaySessionId(info.playSessionId);
        setTitle(entry.title);
        setSubTitle(entry.subTitle);
        setStreamUrl(nextUrl);
        setErrorMessage(null);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "切换剧集失败");
      }
    },
    [session.playlistQueue, showHud],
  );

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
        isMuted: false,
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
  }, [activeItemId, activeMediaSourceId, activePlaySessionId, session.startPositionSec, volume]);

  // External keyboard / mouse / presenter support (iPadOS & Android)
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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleExit, resetTransform, seekBy, showHud, togglePlayPause]);

  // Cleanup timers on unmount
  useEffect(() => {
    resetOsdTimer();
    return () => {
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, [resetOsdTimer]);

  // Touch handlers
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

      // Long-press anywhere (especially edges) -> 2x speed while held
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
      const nextB = Math.max(0.25, Math.min(1, g.startBrightness + delta));
      setBrightness(nextB);
      showHud(`亮度 ${Math.round(nextB * 100)}%`, 800);
    } else if (g.mode === "volume") {
      const delta = -dy / (height * 0.65);
      const nextV = Math.max(0, Math.min(1, g.startVolume + delta));
      setVolume(nextV);
      if (videoRef.current) videoRef.current.volume = nextV;
      showHud(`音量 ${Math.round(nextV * 100)}%`, 800);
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
        className="h-full w-full object-contain transition-transform duration-75"
        style={
          Math.abs(scale - 1) > 0.01 || Math.abs(rotation) > 0.5
            ? { transform: `scale(${scale}) rotate(${rotation}deg)` }
            : undefined
        }
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration)) setDuration(v.duration);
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

      {/* Software Brightness Dim Layer */}
      {brightness < 1 && (
        <div
          className="pointer-events-none fixed inset-0 z-10 bg-black"
          style={{ opacity: Math.max(0, 1 - brightness) }}
        />
      )}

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
          {hudText.startsWith("亮度") && <Sun className="h-4 w-4 text-amber-300" />}
          {hudText.startsWith("音量") && <Volume2 className="h-4 w-4 text-sky-300" />}
          <span>{hudText}</span>
        </div>
      )}

      {/* Error Overlay */}
      {errorMessage && (
        <div
          className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black/85 p-6 text-center backdrop-blur-md"
          onTouchStart={(e) => e.stopPropagation()}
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
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md active:bg-white/20"
              aria-label="返回"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-[16px] font-semibold text-white">{title}</div>
              {subTitle && <div className="truncate text-[12px] text-white/65">{subTitle}</div>}
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            {(Math.abs(scale - 1) > 0.02 || Math.abs(rotation) > 1) && (
              <button
                type="button"
                onClick={resetTransform}
                className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原画面
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSpeedMenuOpen((prev) => !prev);
                resetOsdTimer();
              }}
              className="rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-md"
            >
              {speed}x
            </button>
            {speedMenuOpen && (
              <div className="absolute top-11 right-0 flex flex-col gap-1 rounded-2xl border border-white/15 bg-[#121821]/95 p-1.5 shadow-2xl backdrop-blur-xl">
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
                      opt === speed ? "bg-white text-black" : "text-white/85 hover:bg-white/10",
                    )}
                  >
                    {opt}x
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Bar */}
        <div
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
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {canPrev && (
                <button
                  type="button"
                  onClick={() => void switchEpisode(playlistIndex - 1)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/20"
                  aria-label="上一集"
                >
                  <SkipBack className="h-5 w-5" />
                </button>
              )}
              <button
                type="button"
                onClick={togglePlayPause}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black active:scale-95"
                aria-label={paused ? "播放" : "暂停"}
              >
                {paused ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5 fill-current" />}
              </button>
              {canNext && (
                <button
                  type="button"
                  onClick={() => void switchEpisode(playlistIndex + 1)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/20"
                  aria-label="下一集"
                >
                  <SkipForward className="h-5 w-5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  if (document.fullscreenElement) {
                    void document.exitFullscreen().catch(() => undefined);
                  } else if (containerRef.current?.requestFullscreen) {
                    void containerRef.current.requestFullscreen().catch(() => undefined);
                  } else if ("webkitEnterFullscreen" in v) {
                    (v as HTMLVideoElement & { webkitEnterFullscreen?: () => void }).webkitEnterFullscreen?.();
                  }
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/20"
                aria-label="全屏"
              >
                <Maximize className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
