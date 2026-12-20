import React, { useCallback, useEffect, useRef, useState } from "react";
import { embyApi } from "@/services";
import { formatClockDuration } from "@/lib/format";
import type {
  ChapterDisplayMode,
  MediaSegment,
  MpvChapterItem,
  TrickplayPreviewResult,
} from "@/types";

interface PlayerScrubberProps {
  itemId?: string;
  mediaSourceId?: string;
  positionSeconds: number;
  durationSeconds: number;
  bufferedSeconds: number;
  chapters: MpvChapterItem[];
  segments?: MediaSegment[];
  chapterDisplayMode?: ChapterDisplayMode;
  onSeek: (seconds: number) => void;
  onScrubStateChange?: (scrubbing: boolean) => void;
}

export const PlayerScrubber: React.FC<PlayerScrubberProps> = ({
  itemId,
  mediaSourceId,
  positionSeconds,
  durationSeconds,
  bufferedSeconds,
  chapters,
  segments = [],
  chapterDisplayMode = "always",
  onSeek,
  onScrubStateChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const lastDragSeekAtRef = useRef<number>(0);
  const trickplayCacheRef = useRef<Map<string, TrickplayPreviewResult>>(new Map());
  const trickplayTimerRef = useRef<number | null>(null);

  const [isHovering, setIsHovering] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragSeconds, setDragSeconds] = useState<number | null>(null);
  const [hoverFraction, setHoverFraction] = useState<number | null>(null);
  const [trackWidthPx, setTrackWidthPx] = useState<number>(0);
  const [showRemaining, setShowRemaining] = useState(false);
  const [trickplayPreview, setTrickplayPreview] =
    useState<TrickplayPreviewResult | null>(null);

  // Clear Trickplay cache when active media item changes
  useEffect(() => {
    trickplayCacheRef.current.clear();
    setTrickplayPreview(null);
  }, [itemId, mediaSourceId]);

  const safeDuration = Math.max(0, durationSeconds || 0);
  const effectivePosition =
    isDragging && dragSeconds !== null
      ? dragSeconds
      : Math.min(Math.max(0, positionSeconds || 0), safeDuration || Infinity);

  const playedPercent =
    safeDuration > 0
      ? Math.min(100, Math.max(0, (effectivePosition / safeDuration) * 100))
      : 0;

  const bufferedEnd = Math.min(
    safeDuration,
    (positionSeconds || 0) + Math.max(0, bufferedSeconds || 0),
  );
  const bufferedPercent =
    safeDuration > 0
      ? Math.min(100, Math.max(playedPercent, (bufferedEnd / safeDuration) * 100))
      : 0;

  const computeFraction = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0) {
      setTrackWidthPx(rect.width);
    }
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const findActiveChapter = useCallback(
    (targetSec: number): MpvChapterItem | undefined => {
      if (!chapters || chapters.length === 0) return undefined;
      let matched: MpvChapterItem | undefined;
      for (const ch of chapters) {
        if (ch.timeSeconds <= targetSec + 0.5) {
          matched = ch;
        } else {
          break;
        }
      }
      return matched;
    },
    [chapters],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (safeDuration <= 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const frac = computeFraction(e.clientX);
    const nextSec = frac * safeDuration;
    setIsDragging(true);
    setDragSeconds(nextSec);
    setHoverFraction(frac);
    onScrubStateChange?.(true);
    lastDragSeekAtRef.current = performance.now();
    onSeek(nextSec);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const frac = computeFraction(e.clientX);
    setHoverFraction(frac);
    if (!isDragging || safeDuration <= 0) return;
    const nextSec = frac * safeDuration;
    setDragSeconds(nextSec);

    const now = performance.now();
    if (now - lastDragSeekAtRef.current >= 90) {
      lastDragSeekAtRef.current = now;
      onSeek(nextSec);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const frac = computeFraction(e.clientX);
    const finalSec = frac * safeDuration;
    setIsDragging(false);
    setDragSeconds(null);
    onScrubStateChange?.(false);
    if (safeDuration > 0) {
      onSeek(finalSec);
    }
  };

  const previewFraction =
    isDragging && safeDuration > 0 && dragSeconds !== null
      ? dragSeconds / safeDuration
      : hoverFraction;

  const previewSeconds =
    previewFraction !== null && safeDuration > 0
      ? previewFraction * safeDuration
      : null;

  // Query Trickplay / BIF / Chapter preview with 5-second bucket LRU cache + 65ms debounce
  const quantizedBucket =
    previewSeconds !== null ? Math.floor(Math.max(0, previewSeconds) / 5) : null;

  useEffect(() => {
    if (trickplayTimerRef.current !== null) {
      window.clearTimeout(trickplayTimerRef.current);
      trickplayTimerRef.current = null;
    }

    if (
      (!isHovering && !isDragging) ||
      !itemId ||
      quantizedBucket === null ||
      safeDuration <= 0
    ) {
      return undefined;
    }

    const quantizedSeconds = quantizedBucket * 5;
    const cacheKey = `${itemId}:${mediaSourceId ?? ""}:${quantizedBucket}`;
    const cached = trickplayCacheRef.current.get(cacheKey);
    if (cached) {
      setTrickplayPreview(cached);
      return undefined;
    }

    let cancelled = false;
    trickplayTimerRef.current = window.setTimeout(() => {
      void embyApi
        .getTrickplayPreview({
          itemId,
          mediaSourceId: mediaSourceId || undefined,
          seconds: quantizedSeconds,
          width: 320,
        })
        .then((res) => {
          if (cancelled) return;
          if (trickplayCacheRef.current.size > 400) {
            const firstKey = trickplayCacheRef.current.keys().next().value;
            if (firstKey !== undefined) {
              trickplayCacheRef.current.delete(firstKey);
            }
          }
          trickplayCacheRef.current.set(cacheKey, res);
          setTrickplayPreview(res);
        })
        .catch(() => {
          if (!cancelled) {
            setTrickplayPreview(null);
          }
        });
    }, 65);

    return () => {
      cancelled = true;
      if (trickplayTimerRef.current !== null) {
        window.clearTimeout(trickplayTimerRef.current);
        trickplayTimerRef.current = null;
      }
    };
  }, [isDragging, isHovering, itemId, mediaSourceId, quantizedBucket, safeDuration]);

  const previewChapter =
    previewSeconds !== null ? findActiveChapter(previewSeconds) : undefined;
  const previewSegment =
    previewSeconds !== null
      ? segments.find(
          (seg) =>
            previewSeconds >= seg.startSeconds &&
            previewSeconds <= seg.endSeconds,
        )
      : undefined;
  const chapterLabel =
    previewSegment?.label ||
    previewChapter?.title ||
    trickplayPreview?.chapterName ||
    undefined;

  const hasSpritePreview = Boolean(
    trickplayPreview?.kind === "sprite" &&
      trickplayPreview.imageUrl &&
      (trickplayPreview.spriteWidth ?? 0) > 0 &&
      (trickplayPreview.spriteHeight ?? 0) > 0,
  );
  const hasImagePreview = Boolean(
    trickplayPreview?.kind === "image" &&
      (trickplayPreview.dataUri || trickplayPreview.imageUrl),
  );
  const hasVisualThumbnail = hasSpritePreview || hasImagePreview;

  // Edge clamping for 176px Trickplay card (`[92px, trackWidth - 92px]`)
  const visualCardStyle: React.CSSProperties =
    previewFraction !== null
      ? trackWidthPx > 190
        ? {
            left: `${Math.min(
              trackWidthPx - 92,
              Math.max(92, previewFraction * trackWidthPx),
            )}px`,
          }
        : {
            left: `${Math.min(92, Math.max(8, previewFraction * 100))}%`,
          }
      : { left: "50%" };

  const compactPillStyle: React.CSSProperties = {
    left: `${Math.min(96, Math.max(4, (previewFraction ?? 0) * 100))}%`,
  };

  const showChaptersOnTrack =
    safeDuration > 0 &&
    chapters.length > 0 &&
    (chapterDisplayMode === "always" ||
      (chapterDisplayMode === "hover" && (isHovering || isDragging)));

  const remainingSeconds = Math.max(0, safeDuration - effectivePosition);

  return (
    <div
      className="fixed left-8 right-8 bottom-[68px] z-20 select-none"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* Interactive 18px scrubber hitbox (`55_player_fullscreen.png` + `DESIGN_SPEC_ITER2.md` §4) */}
      <div
        ref={trackRef}
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(effectivePosition)}
        tabIndex={-1}
        onMouseEnter={(e) => {
          setIsHovering(true);
          setTrackWidthPx(e.currentTarget.getBoundingClientRect().width);
        }}
        onMouseLeave={() => {
          setIsHovering(false);
          if (!isDragging) {
            setHoverFraction(null);
          }
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="group relative flex h-[18px] w-full cursor-pointer items-center touch-none"
      >
        {/* Hover Trickplay/BIF 16:9 Thumbnail Card or Compact Pill Fallback */}
        {(isHovering || isDragging) &&
          previewFraction !== null &&
          previewSeconds !== null &&
          (hasVisualThumbnail && trickplayPreview ? (
            <div
              style={visualCardStyle}
              className="pointer-events-none absolute bottom-[26px] w-[176px] -translate-x-1/2 rounded-[12px] border border-white/[0.16] bg-[#12161C]/92 p-[4px] pb-[6px] shadow-[0_12px_28px_rgba(0,0,0,0.62)] backdrop-blur-xl"
            >
              <div className="relative h-[94.5px] w-[168px] overflow-hidden rounded-[8px] bg-[#0E1318]">
                {hasSpritePreview &&
                trickplayPreview.imageUrl &&
                trickplayPreview.spriteWidth &&
                trickplayPreview.spriteHeight ? (
                  <div
                    style={{
                      width: `${trickplayPreview.spriteWidth}px`,
                      height: `${trickplayPreview.spriteHeight}px`,
                      backgroundImage: `url("${trickplayPreview.imageUrl}")`,
                      backgroundPosition: `-${trickplayPreview.spriteX ?? 0}px -${trickplayPreview.spriteY ?? 0}px`,
                      backgroundRepeat: "no-repeat",
                      transformOrigin: "top left",
                      transform: `scale(${168 / trickplayPreview.spriteWidth}, ${94.5 / trickplayPreview.spriteHeight})`,
                    }}
                  />
                ) : (
                  <img
                    src={trickplayPreview.dataUri || trickplayPreview.imageUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
              </div>

              <div className="mt-[5px] px-1 text-center">
                {chapterLabel && (
                  <div className="mb-0.5 truncate text-[11px] font-medium text-white/70">
                    {chapterLabel}
                  </div>
                )}
                <div className="text-[12px] font-semibold text-[#F5F7FA] tabular-nums">
                  {formatClockDuration(previewSeconds, true)}
                </div>
              </div>
            </div>
          ) : (
            <div
              style={compactPillStyle}
              className="pointer-events-none absolute bottom-[22px] -translate-x-1/2 whitespace-nowrap rounded-full border border-white/[0.12] bg-[#12161C]/88 px-2.5 py-1 text-[11.5px] font-semibold text-[#F5F7FA] tabular-nums shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-md"
            >
              {chapterLabel ? (
                <span>
                  <span className="mr-1.5 font-medium text-white/75">
                    {chapterLabel}
                  </span>
                  <span>{formatClockDuration(previewSeconds, true)}</span>
                </span>
              ) : (
                formatClockDuration(previewSeconds, true)
              )}
            </div>
          ))}

        {/* Base track */}
        <div
          className={`relative w-full rounded-full bg-white/30 transition-[height] duration-150 ${
            isHovering || isDragging ? "h-[6px]" : "h-[4px]"
          }`}
        >
          {/* Buffered cache range bar */}
          {bufferedPercent > 0 && (
            <div
              style={{ width: `${bufferedPercent}%` }}
              className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-white/48 transition-[width] duration-150"
            />
          )}

          {/* Played progress fill */}
          <div
            style={{ width: `${playedPercent}%` }}
            className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-white"
          />

          {/* Skippable segment highlights (Intro/Recap amber, Outro/Preview sky) */}
          {safeDuration > 0 &&
            segments.map((seg, idx) => {
              const startPct = Math.max(
                0,
                Math.min(100, (seg.startSeconds / safeDuration) * 100),
              );
              const endPct = Math.max(
                startPct,
                Math.min(100, (seg.endSeconds / safeDuration) * 100),
              );
              const widthPct = endPct - startPct;
              if (widthPct <= 0.15) return null;
              const colorClass =
                seg.kind === "outro" || seg.kind === "preview"
                  ? "bg-[#5AC8FA]/65"
                  : "bg-[#F5B82E]/75";
              return (
                <div
                  key={`${seg.kind}-${seg.startSeconds}-${idx}`}
                  title={seg.label}
                  style={{ left: `${startPct}%`, width: `${widthPct}%` }}
                  className={`pointer-events-none absolute inset-y-0 rounded-full ${colorClass}`}
                />
              );
            })}

          {/* Chapter tick markers */}
          {showChaptersOnTrack &&
            chapters.map((chapter, idx) => {
              if (chapter.timeSeconds <= 0 || chapter.timeSeconds >= safeDuration)
                return null;
              const leftPct = (chapter.timeSeconds / safeDuration) * 100;
              return (
                <div
                  key={`${chapter.timeSeconds}-${idx}`}
                  title={chapter.title}
                  style={{ left: `${leftPct}%` }}
                  className="pointer-events-none absolute top-1/2 h-[8px] w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/75 ring-1 ring-white/55"
                />
              );
            })}

          {/* Scrubber thumb */}
          <div
            style={{ left: `${playedPercent}%` }}
            className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.55)] transition-transform duration-150 ${
              isHovering || isDragging
                ? "h-[14px] w-[14px] scale-105"
                : "h-[12px] w-[12px]"
            }`}
          />
        </div>
      </div>

      {/* Left & Right timestamps (`00:00:16` / `02:19:25`) */}
      <div className="mt-0.5 flex items-center justify-between text-[12px] font-semibold text-white/90 tabular-nums">
        <span className="drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
          {formatClockDuration(effectivePosition, true)}
        </span>
        <button
          type="button"
          onClick={() => setShowRemaining((prev) => !prev)}
          title="点击切换总时长 / 剩余时长"
          className="cursor-pointer text-white/90 hover:text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)] transition"
        >
          {showRemaining && safeDuration > 0
            ? `-${formatClockDuration(remainingSeconds, true)}`
            : formatClockDuration(safeDuration, true)}
        </button>
      </div>
    </div>
  );
};
