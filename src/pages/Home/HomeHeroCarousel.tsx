import React, { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Info, Play, Star } from "lucide-react";
import { resolveBackdropUrl, resolveLogoUrl } from "@/services";
import { cn, formatChineseRuntime } from "@/lib/format";
import type { EmbyItem, EmbyServerAccount, HomeHeroSource } from "@/types";

interface HomeHeroCarouselProps {
  items: EmbyItem[];
  server: EmbyServerAccount;
  source: HomeHeroSource;
  onPlay: (item: EmbyItem) => void;
  onOpenDetail: (item: EmbyItem) => void;
  onActiveItemChange?: (item: EmbyItem | null) => void;
}

const SOURCE_BADGE_LABELS: Record<Exclude<HomeHeroSource, "off">, string> = {
  mixed: "为你精选",
  latest: "最近入库",
  topRated: "高分精选",
  random: "随机推荐",
  favorites: "我的收藏",
};

const AUTO_ADVANCE_MS = 8000;

/**
 * Full-bleed immersive Hero Backdrop Carousel at the top of HomePage.
 * Sits directly behind the transparent 64px AppTitleBar and showcases
 * Movies / Series with high-res 16:9 backdrop art, ClearLogo, metadata & CTAs.
 */
export const HomeHeroCarousel: React.FC<HomeHeroCarouselProps> = ({
  items,
  server,
  source,
  onPlay,
  onOpenDetail,
  onActiveItemChange,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [failedLogos, setFailedLogos] = useState<Record<string, boolean>>({});

  // Clamp index whenever the items list changes
  const safeIndex = items.length > 0 ? activeIndex % items.length : 0;
  const activeItem = items[safeIndex] ?? null;

  useEffect(() => {
    setActiveIndex(0);
  }, [source, server.id]);

  useEffect(() => {
    onActiveItemChange?.(activeItem);
  }, [activeItem, onActiveItemChange]);

  const goNext = useCallback(() => {
    if (items.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % items.length);
  }, [items.length]);

  const goPrev = useCallback(() => {
    if (items.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  }, [items.length]);

  // Auto-advance every 8s unless user hovers over the hero banner
  useEffect(() => {
    if (items.length <= 1 || isHovered) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [items.length, isHovered, safeIndex]);

  if (!activeItem) return null;

  const logoUrl = failedLogos[activeItem.id]
    ? undefined
    : resolveLogoUrl(server, activeItem, 520);
  const isResumable = (activeItem.userData?.playbackPositionTicks ?? 0) > 0;
  const typeLabel = activeItem.type === "Series" ? "剧集" : "电影";
  const sourceBadge = source !== "off" ? SOURCE_BADGE_LABELS[source] : "";
  const ratingText =
    typeof activeItem.communityRating === "number" && activeItem.communityRating > 0
      ? activeItem.communityRating.toFixed(1)
      : null;
  const runtimeText =
    activeItem.type === "Movie" && activeItem.runTimeTicks
      ? formatChineseRuntime(activeItem.runTimeTicks)
      : activeItem.type === "Series" && activeItem.recursiveItemCount
        ? `共 ${activeItem.recursiveItemCount} 集`
        : null;
  const genreText = activeItem.genres?.slice(0, 3).join(" · ");

  return (
    <section
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="home-hero-banner group relative -mx-9 -mt-[76px] mb-2 h-[412px] overflow-hidden select-none"
    >
      {/* Crossfading 16:9 Backdrop Layers */}
      {items.map((item, idx) => {
        const bgUrl = resolveBackdropUrl(server, item, 1920);
        if (!bgUrl) return null;
        const isActive = idx === safeIndex;
        return (
          <img
            key={item.id}
            src={bgUrl}
            alt=""
            draggable={false}
            className={cn(
              "pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_24%] transition-all duration-700 ease-out",
              isActive ? "opacity-100 scale-100" : "opacity-0 scale-[1.03]",
            )}
          />
        );
      })}

      {/* Cinema Scrims: Left readability gradient + Top titlebar veil + Bottom seamless blend */}
      <div
        className="home-hero-scrim-left pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(11, 17, 24, 0.88) 0%, rgba(11, 17, 24, 0.56) 40%, rgba(11, 17, 24, 0.14) 74%, rgba(11, 17, 24, 0.08) 100%)",
        }}
      />
      <div
        className="home-hero-scrim-bottom pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(11, 17, 24, 0.42) 0%, rgba(11, 17, 24, 0.04) 30%, rgba(11, 17, 24, 0.45) 74%, rgba(11, 17, 24, 0.96) 100%)",
        }}
      />

      {/* Left / Right Manual Navigation Arrows (appear on hover) */}
      {items.length > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="上一张海报"
            className="home-hero-nav absolute left-4 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/[0.16] bg-black/45 text-white/90 opacity-0 backdrop-blur-md transition duration-200 hover:bg-black/65 hover:text-white group-hover:opacity-100"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="下一张海报"
            className="home-hero-nav absolute right-4 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/[0.16] bg-black/45 text-white/90 opacity-0 backdrop-blur-md transition duration-200 hover:bg-black/65 hover:text-white group-hover:opacity-100"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Foreground Content: Bottom-Left Info + CTAs & Bottom-Right Pagination */}
      <div className="relative z-10 flex h-full flex-col justify-end px-9 pb-7 pt-[76px]">
        <div className="flex items-end justify-between gap-6">
          <div className="max-w-[560px] min-w-0">
            {/* Source & Type Badges */}
            <div className="mb-2.5 flex items-center gap-2">
              {sourceBadge && (
                <span className="home-hero-badge inline-flex items-center rounded-full border border-white/20 bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white/95 backdrop-blur-md">
                  {sourceBadge}
                </span>
              )}
              <span className="home-hero-badge inline-flex items-center rounded-full border border-white/15 bg-black/35 px-2.5 py-0.5 text-[11px] font-medium text-white/85 backdrop-blur-md">
                {typeLabel}
              </span>
            </div>

            {/* ClearLogo or Bold Fallback Title */}
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={activeItem.name}
                onError={() =>
                  setFailedLogos((prev) => ({ ...prev, [activeItem.id]: true }))
                }
                className="mb-3 max-h-[72px] max-w-[340px] object-contain object-left drop-shadow-[0_4px_18px_rgba(0,0,0,0.65)]"
              />
            ) : (
              <h1 className="home-hero-title mb-2.5 line-clamp-1 text-[32px] font-bold leading-tight tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)]">
                {activeItem.name}
              </h1>
            )}

            {/* Metadata Row */}
            <div className="home-hero-meta mb-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] font-medium text-white/85">
              {ratingText && (
                <span className="inline-flex items-center gap-1 text-[#F5C518]">
                  <Star className="h-3.5 w-3.5 fill-current" />
                  <span className="font-semibold tabular-nums">{ratingText}</span>
                </span>
              )}
              {activeItem.productionYear && (
                <span className="tabular-nums">{activeItem.productionYear}</span>
              )}
              {runtimeText && (
                <>
                  <span className="text-white/40">·</span>
                  <span>{runtimeText}</span>
                </>
              )}
              {genreText && (
                <>
                  <span className="text-white/40">·</span>
                  <span className="truncate">{genreText}</span>
                </>
              )}
            </div>

            {/* 2-line Overview */}
            {activeItem.overview && (
              <p className="home-hero-overview mb-4 line-clamp-2 max-w-[520px] text-[13px] leading-relaxed text-white/80">
                {activeItem.overview}
              </p>
            )}

            {/* Primary & Secondary Action Pills */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onPlay(activeItem)}
                className="home-hero-cta-primary inline-flex h-[38px] items-center gap-2 rounded-full bg-[#F5F7FA] px-5 text-[13px] font-semibold text-[#0E1318] shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition hover:bg-white active:scale-[0.98]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>{isResumable ? "继续观看" : "立即播放"}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenDetail(activeItem)}
                className="home-hero-cta-secondary inline-flex h-[38px] items-center gap-1.5 rounded-full border border-white/22 bg-white/12 px-4 text-[13px] font-medium text-white backdrop-blur-md transition hover:border-white/35 hover:bg-white/20 active:scale-[0.98]"
              >
                <Info className="h-3.5 w-3.5" />
                <span>查看详情</span>
              </button>
            </div>
          </div>

          {/* Bottom-Right Slide Indicators */}
          {items.length > 1 && (
            <div className="flex shrink-0 items-center gap-1.5 pb-1">
              {items.map((item, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`切换到 ${item.name}`}
                    title={item.name}
                    onClick={() => setActiveIndex(idx)}
                    className={cn(
                      "home-hero-dot h-1.5 rounded-full transition-all duration-300",
                      isActive
                        ? "w-6 bg-white"
                        : "w-1.5 bg-white/40 hover:bg-white/70",
                    )}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
