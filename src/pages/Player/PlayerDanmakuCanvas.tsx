import React, { useEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/format";
import { processDanmakuComments } from "@/lib/danmakuFilter";
import type { DanmakuComment, DanmakuSettings } from "@/types";

interface PlayerDanmakuCanvasProps {
  comments: DanmakuComment[];
  settings: DanmakuSettings;
  positionSeconds: number;
  paused: boolean;
  suspended?: boolean;
  buffering: boolean;
  playbackSpeed: number;
}

interface ActiveScrollItem {
  id: number;
  text: string;
  colorHex: string;
  lane: number;
  startSec: number;
  durationSec: number;
  widthPx: number;
  velocityPxPerSec: number;
}

interface ActiveFixedItem {
  id: number;
  text: string;
  colorHex: string;
  lane: number;
  startSec: number;
  durationSec: number;
  widthPx: number;
}

/**
 * High-FPS HTML5 `<canvas>` Danmaku Overlay (`z-[18]`, `pointer-events-none`, `bg-transparent`).
 *
 * CRITICAL Lifecycle & Transparency Rules:
 * 1. NEVER unmounts `<canvas>` when `settings.enabled` toggles — keeps the `requestAnimationFrame`
 *    loop and HiDPI backing store alive at all times, hiding cleanly via `opacity-0` when disabled.
 * 2. Uses `clearRect` every frame with zero background fill so `mpv.exe`'s hardware-decoded
 *    D3D11 video plane in the Win32 Owned Overlay Pair shines directly underneath.
 * 3. Mounted outside the idle-fading OSD bar wrapper so Danmaku remains 100% visible when controls auto-hide.
 */
export const PlayerDanmakuCanvas: React.FC<PlayerDanmakuCanvasProps> = ({
  comments,
  settings,
  positionSeconds,
  paused,
  suspended = false,
  buffering,
  playbackSpeed,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Filter & optionally merge duplicates whenever comments or filter rules change
  const effectiveComments = useMemo(
    () => processDanmakuComments(comments, settings).processed,
    [
      comments,
      settings.blockScroll,
      settings.blockTop,
      settings.blockBottom,
      settings.blockColor,
      settings.blockedKeywords,
      settings.mergeDuplicates,
    ],
  );

  // Live refs read inside the 60/120Hz rAF loop
  const commentsRef = useRef<DanmakuComment[]>(effectiveComments);
  const settingsRef = useRef<DanmakuSettings>(settings);
  const pausedRef = useRef<boolean>(paused);
  const suspendedRef = useRef<boolean>(suspended);
  const bufferingRef = useRef<boolean>(buffering);
  const playbackSpeedRef = useRef<number>(playbackSpeed || 1.0);

  useEffect(() => {
    suspendedRef.current = suspended;
  }, [suspended]);

  // Smooth inter-frame clock anchored to `mpv` `positionSeconds` updates (~5Hz -> 60/144Hz)
  const clockRef = useRef<{
    mediaSec: number;
    perfNow: number;
    initialized: boolean;
  }>({
    mediaSec: positionSeconds || 0,
    perfNow: typeof performance !== "undefined" ? performance.now() : 0,
    initialized: false,
  });

  // Active lane state & cursor into sorted `comments`
  const cursorIdxRef = useRef<number>(0);
  const nextItemIdRef = useRef<number>(1);
  const activeScrollRef = useRef<ActiveScrollItem[]>([]);
  const activeTopRef = useRef<ActiveFixedItem[]>([]);
  const activeBottomRef = useRef<ActiveFixedItem[]>([]);
  const widthCacheRef = useRef<Map<string, number>>(new Map());
  const widthCacheFontKeyRef = useRef<string>("");
  const needsResyncRef = useRef<boolean>(true);

  useEffect(() => {
    commentsRef.current = effectiveComments;
    activeScrollRef.current = [];
    activeTopRef.current = [];
    activeBottomRef.current = [];
    cursorIdxRef.current = 0;
    needsResyncRef.current = true;
  }, [effectiveComments]);

  useEffect(() => {
    const prevEnabled = settingsRef.current.enabled;
    const prevDelay = settingsRef.current.delaySeconds;
    settingsRef.current = settings;
    if ((!prevEnabled && settings.enabled) || Math.abs(prevDelay - settings.delaySeconds) > 0.05) {
      clockRef.current.perfNow = performance.now();
      needsResyncRef.current = true;
    }
  }, [settings]);

  useEffect(() => {
    const now = performance.now();
    if (paused && !pausedRef.current) {
      const elapsed = (now - clockRef.current.perfNow) / 1000;
      if (!bufferingRef.current) {
        clockRef.current.mediaSec += elapsed * playbackSpeedRef.current;
      }
      clockRef.current.perfNow = now;
    } else if (!paused && pausedRef.current) {
      clockRef.current.perfNow = now;
    }
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const now = performance.now();
    if (buffering && !bufferingRef.current) {
      const elapsed = (now - clockRef.current.perfNow) / 1000;
      if (!pausedRef.current) {
        clockRef.current.mediaSec += elapsed * playbackSpeedRef.current;
      }
      clockRef.current.perfNow = now;
    } else if (!buffering && bufferingRef.current) {
      clockRef.current.perfNow = now;
    }
    bufferingRef.current = buffering;
  }, [buffering]);

  useEffect(() => {
    const now = performance.now();
    if (!pausedRef.current && !bufferingRef.current) {
      const elapsed = (now - clockRef.current.perfNow) / 1000;
      clockRef.current.mediaSec += elapsed * playbackSpeedRef.current;
    }
    clockRef.current.perfNow = now;
    playbackSpeedRef.current = playbackSpeed || 1.0;
  }, [playbackSpeed]);

  // Anchor/reconcile smooth clock whenever `positionSeconds` arrives from mpv
  useEffect(() => {
    const now = performance.now();
    const clk = clockRef.current;
    if (!clk.initialized) {
      clk.mediaSec = positionSeconds || 0;
      clk.perfNow = now;
      clk.initialized = true;
      needsResyncRef.current = true;
      return;
    }

    const predicted =
      pausedRef.current || bufferingRef.current
        ? clk.mediaSec
        : clk.mediaSec + ((now - clk.perfNow) / 1000) * playbackSpeedRef.current;

    const drift = (positionSeconds || 0) - predicted;
    if (Math.abs(drift) > 0.65) {
      clk.mediaSec = positionSeconds || 0;
      clk.perfNow = now;
      activeScrollRef.current = [];
      activeTopRef.current = [];
      activeBottomRef.current = [];
      needsResyncRef.current = true;
    } else {
      clk.mediaSec = predicted + drift * 0.35;
      clk.perfNow = now;
    }
  }, [positionSeconds]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let rafId = 0;
    let logicalW = 0;
    let logicalH = 0;
    let currentDpr = 0;

    const ensureCanvasMetrics = () => {
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const nextW = Math.max(1, window.innerWidth || canvas.clientWidth || 1280);
      const nextH = Math.max(1, window.innerHeight || canvas.clientHeight || 720);
      if (nextW !== logicalW || nextH !== logicalH || dpr !== currentDpr) {
        logicalW = nextW;
        logicalH = nextH;
        currentDpr = dpr;
        canvas.width = Math.floor(logicalW * dpr);
        canvas.height = Math.floor(logicalH * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    ensureCanvasMetrics();
    window.addEventListener("resize", ensureCanvasMetrics);

    const measureTextCached = (text: string, fontSpec: string): number => {
      if (widthCacheFontKeyRef.current !== fontSpec) {
        widthCacheRef.current.clear();
        widthCacheFontKeyRef.current = fontSpec;
      }
      const hit = widthCacheRef.current.get(text);
      if (hit !== undefined) return hit;
      if (widthCacheRef.current.size > 3000) {
        widthCacheRef.current.clear();
      }
      const measured = Math.ceil(ctx.measureText(text).width);
      widthCacheRef.current.set(text, measured);
      return measured;
    };

    const lowerBound = (list: DanmakuComment[], targetRawTime: number): number => {
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (list[mid].timeSeconds < targetRawTime) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      return lo;
    };

    const spawnComment = (
      c: DanmakuComment,
      spawnMediaTime: number,
      currentMediaTime: number,
      cfg: DanmakuSettings,
      fontSpec: string,
    ) => {
      if (!c.text) return;
      const maxOnScreen = Math.max(0, Math.floor(cfg.maxOnScreen ?? 0));
      if (maxOnScreen > 0) {
        const activeCount =
          activeScrollRef.current.length +
          activeTopRef.current.length +
          activeBottomRef.current.length;
        if (activeCount >= maxOnScreen) return;
      }
      const textWidth = measureTextCached(c.text, fontSpec);
      const speedFactor =
        Math.max(0.35, cfg.speed || 1.0) *
        (cfg.followPlaybackSpeed ? Math.max(0.25, playbackSpeedRef.current) : 1.0);

      if (c.mode === "top") {
        const maxRows = Math.max(0, Math.floor(cfg.rowsTop ?? 3));
        if (maxRows <= 0) return;
        const durationSec =
          4.2 /
          (cfg.followPlaybackSpeed
            ? Math.max(0.4, playbackSpeedRef.current)
            : 1.0);
        if (currentMediaTime >= spawnMediaTime + durationSec) return;

        for (let lane = 0; lane < maxRows; lane++) {
          const occupied = activeTopRef.current.some(
            (item) =>
              item.lane === lane &&
              item.startSec + item.durationSec > spawnMediaTime + 0.05,
          );
          if (!occupied) {
            activeTopRef.current.push({
              id: nextItemIdRef.current++,
              text: c.text,
              colorHex: c.colorHex || "#FFFFFF",
              lane,
              startSec: spawnMediaTime,
              durationSec,
              widthPx: textWidth,
            });
            return;
          }
        }
        return;
      }

      if (c.mode === "bottom") {
        const maxRows = Math.max(0, Math.floor(cfg.rowsBottom ?? 3));
        if (maxRows <= 0) return;
        const durationSec =
          4.2 /
          (cfg.followPlaybackSpeed
            ? Math.max(0.4, playbackSpeedRef.current)
            : 1.0);
        if (currentMediaTime >= spawnMediaTime + durationSec) return;

        for (let lane = 0; lane < maxRows; lane++) {
          const occupied = activeBottomRef.current.some(
            (item) =>
              item.lane === lane &&
              item.startSec + item.durationSec > spawnMediaTime + 0.05,
          );
          if (!occupied) {
            activeBottomRef.current.push({
              id: nextItemIdRef.current++,
              text: c.text,
              colorHex: c.colorHex || "#FFFFFF",
              lane,
              startSec: spawnMediaTime,
              durationSec,
              widthPx: textWidth,
            });
            return;
          }
        }
        return;
      }

      // Default: scrolling horizontal danmaku (`mode === "scroll"`)
      const maxRows = Math.max(0, Math.floor(cfg.rowsScroll ?? 5));
      if (maxRows <= 0) return;
      const widthScale = Math.max(0.75, Math.min(1.45, logicalW / 1440));
      const durationSec = (8.6 * widthScale) / speedFactor;
      if (currentMediaTime >= spawnMediaTime + durationSec) return;

      const totalTravel = logicalW + textWidth;
      const velocity = totalTravel / durationSec;
      const minSpacingPx = 32;

      for (let lane = 0; lane < maxRows; lane++) {
        let lastInLane: ActiveScrollItem | null = null;
        for (let i = activeScrollRef.current.length - 1; i >= 0; i--) {
          if (activeScrollRef.current[i].lane === lane) {
            lastInLane = activeScrollRef.current[i];
            break;
          }
        }

        let canPlace = true;
        if (lastInLane) {
          const elapsedAtSpawn = spawnMediaTime - lastInLane.startSec;
          const prevXAtSpawn =
            logicalW - lastInLane.velocityPxPerSec * elapsedAtSpawn;
          const prevRightEdge = prevXAtSpawn + lastInLane.widthPx;

          if (prevRightEdge + minSpacingPx > logicalW) {
            canPlace = false;
          } else if (velocity > lastInLane.velocityPxPerSec) {
            const gapNow = logicalW - prevRightEdge - minSpacingPx;
            const catchupSec = gapNow / (velocity - lastInLane.velocityPxPerSec);
            const prevRemainingSec = lastInLane.durationSec - elapsedAtSpawn;
            if (catchupSec < prevRemainingSec) {
              canPlace = false;
            }
          }
        }

        if (canPlace) {
          activeScrollRef.current.push({
            id: nextItemIdRef.current++,
            text: c.text,
            colorHex: c.colorHex || "#FFFFFF",
            lane,
            startSec: spawnMediaTime,
            durationSec,
            widthPx: textWidth,
            velocityPxPerSec: velocity,
          });
          return;
        }
      }
    };

    let clearedWhileSuspended = false;
    const renderFrame = (now: number) => {
      if (suspendedRef.current) {
        if (!clearedWhileSuspended) {
          ensureCanvasMetrics();
          ctx.clearRect(0, 0, logicalW, logicalH);
          needsResyncRef.current = true;
          clearedWhileSuspended = true;
        }
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      clearedWhileSuspended = false;
      ensureCanvasMetrics();
      ctx.clearRect(0, 0, logicalW, logicalH);

      const cfg = settingsRef.current;
      const list = commentsRef.current;
      if (!cfg.enabled || list.length === 0) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const clk = clockRef.current;
      const currentMediaSec =
        pausedRef.current || bufferingRef.current
          ? clk.mediaSec
          : clk.mediaSec +
            ((now - clk.perfNow) / 1000) * playbackSpeedRef.current;

      const delay = cfg.delaySeconds || 0;
      const fontPx = Math.max(
        14,
        Math.round((cfg.fontSize || 26) * (cfg.scale || 1.0)),
      );
      const lineGap = Math.max(0, cfg.gap ?? 4);
      const lineHeight = fontPx + lineGap;
      const fontWeight = cfg.fontWeight || 600;
      const outlineStyle = cfg.outlineStyle || "stroke";
      const fontSpec = `${fontWeight} ${fontPx}px "${cfg.fontFamily || "Microsoft YaHei UI"}", "Microsoft YaHei UI", "PingFang SC", sans-serif`;

      ctx.font = fontSpec;
      ctx.textBaseline = "top";
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.globalAlpha = Math.min(1, Math.max(0.08, (cfg.opacity ?? 100) / 100));

      const drawDanmakuText = (text: string, x: number, y: number, colorHex: string) => {
        if (outlineStyle === "shadow") {
          ctx.shadowColor = "rgba(0, 0, 0, 0.92)";
          ctx.shadowBlur = 4;
          ctx.shadowOffsetX = 1.5;
          ctx.shadowOffsetY = 1.5;
          ctx.fillStyle = colorHex;
          ctx.fillText(text, x, y);
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
        } else if (outlineStyle === "none") {
          ctx.fillStyle = colorHex;
          ctx.fillText(text, x, y);
        } else {
          ctx.lineWidth =
            outlineStyle === "heavy"
              ? Math.max(3.6, fontPx * 0.145)
              : Math.max(2.2, fontPx * 0.095);
          ctx.strokeStyle =
            outlineStyle === "heavy"
              ? "rgba(0, 0, 0, 0.96)"
              : "rgba(0, 0, 0, 0.88)";
          ctx.strokeText(text, x, y);
          ctx.fillStyle = colorHex;
          ctx.fillText(text, x, y);
        }
      };

      if (needsResyncRef.current) {
        needsResyncRef.current = false;
        activeScrollRef.current = [];
        activeTopRef.current = [];
        activeBottomRef.current = [];
        const lookbackWindow = 10.0;
        const startRaw = currentMediaSec - delay - lookbackWindow;
        let idx = lowerBound(list, startRaw);
        while (
          idx < list.length &&
          list[idx].timeSeconds + delay <= currentMediaSec
        ) {
          const c = list[idx];
          spawnComment(c, c.timeSeconds + delay, currentMediaSec, cfg, fontSpec);
          idx++;
        }
        cursorIdxRef.current = idx;
      } else {
        let idx = cursorIdxRef.current;
        while (
          idx < list.length &&
          list[idx].timeSeconds + delay <= currentMediaSec
        ) {
          const c = list[idx];
          const scheduled = c.timeSeconds + delay;
          if (currentMediaSec - scheduled <= 1.0) {
            spawnComment(c, scheduled, currentMediaSec, cfg, fontSpec);
          }
          idx++;
        }
        cursorIdxRef.current = idx;
      }

      const topMargin = 24;
      const preventSub = cfg.preventSubtitleOverlap ?? true;
      const bottomMargin = preventSub ? 120 : 48;
      const displayArea = Math.min(1.0, Math.max(0.25, cfg.displayArea ?? 1.0));
      const usableHeight = Math.max(fontPx, logicalH - topMargin - (preventSub ? 120 : 32));
      const maxScrollBottomY = topMargin + usableHeight * displayArea;

      // Prune & draw scrolling danmaku
      const nextScroll: ActiveScrollItem[] = [];
      for (const item of activeScrollRef.current) {
        const elapsed = currentMediaSec - item.startSec;
        if (elapsed < -0.25 || elapsed >= item.durationSec) continue;
        const x = logicalW - item.velocityPxPerSec * Math.max(0, elapsed);
        if (x + item.widthPx < -10) continue;
        const y = topMargin + item.lane * lineHeight;
        if (y + fontPx <= maxScrollBottomY) {
          drawDanmakuText(item.text, x, y, item.colorHex);
        }
        nextScroll.push(item);
      }
      activeScrollRef.current = nextScroll;

      // Prune & draw top fixed danmaku
      const nextTop: ActiveFixedItem[] = [];
      for (const item of activeTopRef.current) {
        const elapsed = currentMediaSec - item.startSec;
        if (elapsed < -0.25 || elapsed >= item.durationSec) continue;
        const x = (logicalW - item.widthPx) / 2;
        const y = topMargin + item.lane * lineHeight;
        if (y + fontPx <= maxScrollBottomY) {
          drawDanmakuText(item.text, x, y, item.colorHex);
        }
        nextTop.push(item);
      }
      activeTopRef.current = nextTop;

      // Prune & draw bottom fixed danmaku
      const nextBottom: ActiveFixedItem[] = [];
      for (const item of activeBottomRef.current) {
        const elapsed = currentMediaSec - item.startSec;
        if (elapsed < -0.25 || elapsed >= item.durationSec) continue;
        const x = (logicalW - item.widthPx) / 2;
        const y = logicalH - bottomMargin - fontPx - item.lane * lineHeight;
        if (y >= topMargin) {
          drawDanmakuText(item.text, x, y, item.colorHex);
        }
        nextBottom.push(item);
      }
      activeBottomRef.current = nextBottom;

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", ensureCanvasMetrics);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={cn(
        "pointer-events-none fixed inset-0 z-[18] h-screen w-screen bg-transparent transition-opacity duration-150",
        settings.enabled ? "opacity-100" : "opacity-0",
      )}
    />
  );
};
