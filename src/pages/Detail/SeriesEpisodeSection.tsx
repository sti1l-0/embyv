import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRightToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontal,
  LayoutGrid,
  Loader2,
  Play,
} from "lucide-react";
import { cn, formatChineseRuntime, formatClockDuration, ticksToSeconds } from "@/lib/format";
import { buildEmbyImageUrl } from "@/services";
import type { EmbyItem, EmbyServerAccount } from "@/types";
import { TrackDropdown, type DropdownOption } from "./TrackDropdown";
import { JumpEpisodeModal } from "./JumpEpisodeModal";
import { computeResumeProgressPercent } from "./detailHelpers";

export type EpisodeViewMode = "cards" | "pills";

const EPISODE_VIEW_MODE_KEY = "emby_mpv_series_ep_view_mode";

function loadEpisodeViewMode(): EpisodeViewMode {
  if (typeof window === "undefined") return "cards";
  try {
    const saved = window.localStorage.getItem(EPISODE_VIEW_MODE_KEY);
    if (saved === "pills" || saved === "cards") return saved;
  } catch {
    // Ignore
  }
  return "cards";
}

interface SeriesEpisodeSectionProps {
  seasons: EmbyItem[];
  selectedSeasonId: string;
  onSelectSeason: (seasonId: string) => void;
  episodes: EmbyItem[];
  episodesLoading?: boolean;
  selectedEpisodeId: string;
  onSelectEpisode: (episode: EmbyItem) => void;
  onPlayEpisode: (episode: EmbyItem) => void;
  server: EmbyServerAccount | null;
  fallbackBackdropUrl?: string;
}

const EpisodeThumbCard: React.FC<{
  episode: EmbyItem;
  ordinal: number;
  selected: boolean;
  server: EmbyServerAccount | null;
  fallbackBackdropUrl?: string;
  onSelect: () => void;
  onPlay: () => void;
  cardRef?: (node: HTMLDivElement | null) => void;
}> = ({
  episode,
  ordinal,
  selected,
  server,
  fallbackBackdropUrl,
  onSelect,
  onPlay,
  cardRef,
}) => {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const primaryUrl = episode.imageTags?.primary
    ? buildEmbyImageUrl(server, episode.id, "Primary", {
        tag: episode.imageTags.primary,
        maxWidth: 480,
      })
    : episode.imageTags?.thumb
      ? buildEmbyImageUrl(server, episode.id, "Thumb", {
          tag: episode.imageTags.thumb,
          maxWidth: 480,
        })
      : fallbackBackdropUrl;

  const epNum = episode.indexNumber ?? ordinal;
  const epTitle = episode.name ? `${epNum}. ${episode.name}` : `第 ${epNum} 集`;
  const played = Boolean(episode.userData?.played);
  const posTicks = episode.userData?.playbackPositionTicks ?? 0;
  const progressPct = computeResumeProgressPercent(posTicks, episode.runTimeTicks);

  const tooltipLines = [
    epTitle,
    episode.runTimeTicks
      ? `时长: ${formatChineseRuntime(episode.runTimeTicks)}${
          posTicks > 0 ? ` (已看 ${formatClockDuration(ticksToSeconds(posTicks))})` : ""
        }`
      : "",
    episode.overview ?? "",
  ].filter(Boolean);

  return (
    <div
      ref={cardRef}
      title={tooltipLines.join("\n")}
      onClick={() => {
        if (selected) {
          onPlay();
        } else {
          onSelect();
        }
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        onPlay();
      }}
      className="group/ep w-[204px] shrink-0 cursor-pointer select-none"
    >
      {/* 16:9 Thumbnail (`204×115px`, `rounded-[10px]`) */}
      <div
        className={cn(
          "relative h-[115px] w-[204px] overflow-hidden rounded-[10px] bg-[#181E26] transition-all duration-180",
          selected
            ? "border-2 border-[#F5F7FA] shadow-[0_10px_24px_rgba(0,0,0,0.45)]"
            : "border border-white/[0.08] group-hover/ep:scale-[1.025] group-hover/ep:border-white/[0.24] group-hover/ep:shadow-[0_10px_24px_rgba(0,0,0,0.42)]",
        )}
      >
        {!imgLoaded && !imgError && primaryUrl && (
          <div className="absolute inset-0 animate-pulse bg-[#1B222C]" />
        )}

        {primaryUrl && !imgError ? (
          <img
            src={primaryUrl}
            alt={epTitle}
            loading="lazy"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            className={cn(
              "h-full w-full object-cover transition-opacity duration-200",
              imgLoaded ? "opacity-100" : "opacity-0",
            )}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#181E26] text-[13px] font-semibold text-white/35">
            EP {epNum}
          </div>
        )}

        {/* Direct 1-click Play overlay trigger */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          title={`立即播放 ${epTitle}`}
          className={cn(
            "absolute inset-0 flex items-center justify-center bg-black/28 transition-opacity duration-150",
            selected
              ? "opacity-0 group-hover/ep:opacity-100"
              : "opacity-0 group-hover/ep:opacity-100",
          )}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F5F7FA]/95 text-[#0E1318] shadow-[0_4px_14px_rgba(0,0,0,0.5)] transition hover:scale-105">
            <Play className="ml-0.5 h-4 w-4 fill-[#0E1318]" />
          </span>
        </button>

        {/* Top-right `18px` white `✓` circle when `played` (`26_series_detail_hero.png`) */}
        {played && (
          <span
            title="已观看"
            className="pointer-events-none absolute right-[6px] top-[6px] z-10 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#F5F7FA] text-[#0E1318] shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
          >
            <Check className="h-[11px] w-[11px]" strokeWidth={2.6} />
          </span>
        )}

        {/* Bottom `3.5px` white progress bar when `positionTicks > 0` */}
        {posTicks > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[3.5px] bg-white/[0.24]">
            <div
              className="h-full rounded-r-full bg-white"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Episode Number + Title (`margin-top: 8px`) */}
      <div
        className={cn(
          "mt-[8px] line-clamp-2 text-[13px] leading-[1.38] transition",
          selected ? "font-semibold text-white" : "text-[#F5F7FA]/92 group-hover/ep:text-white",
        )}
      >
        {epTitle}
      </div>
    </div>
  );
};

/**
 * Series Season Bar + Episode View Mode Switcher (`26`, `27`, `28`, `29`).
 */
export const SeriesEpisodeSection: React.FC<SeriesEpisodeSectionProps> = ({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  episodes,
  episodesLoading = false,
  selectedEpisodeId,
  onSelectEpisode,
  onPlayEpisode,
  server,
  fallbackBackdropUrl,
}) => {
  const [viewMode, setViewMode] = useState<EpisodeViewMode>(() => loadEpisodeViewMode());
  const [jumpModalOpen, setJumpModalOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const itemNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const toggleViewMode = () => {
    setViewMode((prev) => {
      const next: EpisodeViewMode = prev === "cards" ? "pills" : "cards";
      try {
        window.localStorage.setItem(EPISODE_VIEW_MODE_KEY, next);
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const updateScrollEdges = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || viewMode !== "cards") {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, [viewMode]);

  useEffect(() => {
    updateScrollEdges();
    const el = scrollContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => updateScrollEdges());
    observer.observe(el);
    return () => observer.disconnect();
  }, [episodes, viewMode, updateScrollEdges]);

  // Auto-scroll active episode card into view when selectedEpisodeId or viewMode changes
  useEffect(() => {
    if (!selectedEpisodeId) return;
    const node = itemNodesRef.current.get(selectedEpisodeId);
    if (node) {
      node.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }, [selectedEpisodeId, viewMode, episodes.length]);

  const seasonOptions: DropdownOption<string>[] = seasons.map((season, idx) => {
    const fallbackName =
      typeof season.indexNumber === "number"
        ? season.indexNumber === 0
          ? "特典"
          : `第 ${season.indexNumber} 季`
        : `第 ${idx + 1} 季`;
    return {
      value: season.id,
      label: season.name || fallbackName,
    };
  });

  const scrollCardsBy = (direction: -1 | 1) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(420, Math.floor(el.clientWidth * 0.75)),
      behavior: "smooth",
    });
  };

  return (
    <section className="relative z-10 px-[44px] pt-[28px]">
      {/* Season Bar (`26`, `27`, `29`) */}
      <div className="mb-[14px] flex items-center justify-between gap-4">
        {/* Left: Season Dropdown (`第 X 季 ▾`) */}
        {seasonOptions.length > 0 ? (
          <TrackDropdown<string>
            value={selectedSeasonId}
            options={seasonOptions}
            onChange={onSelectSeason}
            staticWhenSingle={false}
            showCheckmark={false}
            minWidthClass="w-[140px]"
          />
        ) : (
          <div className="flex h-[36px] min-w-[136px] items-center rounded-full border border-white/[0.12] bg-[#141920]/72 px-[16px] text-[13px] text-[#F5F7FA]">
            第 1 季
          </div>
        )}

        {/* Right: Episode Count + View Mode Toggle + Jump-To Trigger */}
        <div className="flex items-center gap-[10px]">
          <span className="text-[12px] text-white/[0.75] [font-variant-numeric:tabular-nums]">
            共{episodes.length}集
          </span>

          <button
            type="button"
            onClick={toggleViewMode}
            title={viewMode === "cards" ? "切换为纯数字选集" : "切换为缩略图选集"}
            className="flex h-[32px] w-[32px] items-center justify-center rounded-full border border-white/[0.12] bg-[#141920]/72 text-white/85 backdrop-blur-md transition hover:border-white/[0.24] hover:bg-[#1C222B] hover:text-white"
          >
            {viewMode === "cards" ? (
              <LayoutGrid className="h-[15px] w-[15px]" />
            ) : (
              <GalleryHorizontal className="h-[15px] w-[15px]" />
            )}
          </button>

          <button
            type="button"
            disabled={episodes.length === 0}
            onClick={() => setJumpModalOpen(true)}
            title="跳至指定集数"
            className="flex h-[32px] w-[32px] items-center justify-center rounded-full border border-white/[0.12] bg-[#141920]/72 text-white/85 backdrop-blur-md transition hover:border-white/[0.24] hover:bg-[#1C222B] hover:text-white disabled:opacity-40"
          >
            <ArrowRightToLine className="h-[15px] w-[15px]" />
          </button>
        </div>
      </div>

      {/* Episodes Body */}
      {episodesLoading ? (
        <div className="flex h-[142px] items-center justify-center gap-2 rounded-[14px] border border-white/[0.06] bg-white/[0.02] text-[13px] text-white/60">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>正在加载剧集列表…</span>
        </div>
      ) : episodes.length === 0 ? (
        <div className="flex h-[110px] items-center justify-center rounded-[14px] border border-white/[0.06] bg-white/[0.02] text-[13px] text-white/55">
          当前季暂无剧集数据
        </div>
      ) : viewMode === "cards" ? (
        /* Mode 1: 16:9 Thumbnail Horizontal Scroll (`26_series_detail_hero.png`) */
        <div className="group/epstrip relative">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollCardsBy(-1)}
              aria-label="向左滚动选集"
              className="absolute left-1.5 top-[40px] z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.18] bg-[#161C24]/90 text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.55)] backdrop-blur-xl transition group-hover/epstrip:opacity-100 hover:bg-[#222A35]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}

          <div
            ref={scrollContainerRef}
            onScroll={updateScrollEdges}
            onWheel={(e) => {
              const el = scrollContainerRef.current;
              if (!el) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
                el.scrollLeft += e.deltaY;
              }
            }}
            className="flex gap-[14px] overflow-x-auto pb-[6px] pt-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {episodes.map((ep, idx) => (
              <EpisodeThumbCard
                key={ep.id}
                episode={ep}
                ordinal={idx + 1}
                selected={ep.id === selectedEpisodeId}
                server={server}
                fallbackBackdropUrl={fallbackBackdropUrl}
                onSelect={() => onSelectEpisode(ep)}
                onPlay={() => onPlayEpisode(ep)}
                cardRef={(node) => {
                  if (node) {
                    itemNodesRef.current.set(ep.id, node);
                  } else {
                    itemNodesRef.current.delete(ep.id);
                  }
                }}
              />
            ))}
          </div>

          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollCardsBy(1)}
              aria-label="向右滚动选集"
              className="absolute right-1.5 top-[40px] z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.18] bg-[#161C24]/90 text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.55)] backdrop-blur-xl transition group-hover/epstrip:opacity-100 hover:bg-[#222A35]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : (
        /* Mode 2: Number Pills (`29_series_episode_numbers.png`) */
        <div className="flex flex-wrap gap-[10px]">
          {episodes.map((ep, idx) => {
            const epNum = ep.indexNumber ?? idx + 1;
            const selected = ep.id === selectedEpisodeId;
            const played = Boolean(ep.userData?.played);
            const posTicks = ep.userData?.playbackPositionTicks ?? 0;
            const progressPct = computeResumeProgressPercent(posTicks, ep.runTimeTicks);
            const fullTitle = ep.name ? `第 ${epNum} 集 · ${ep.name}` : `第 ${epNum} 集`;

            return (
              <button
                key={ep.id}
                ref={(node) => {
                  if (node) {
                    itemNodesRef.current.set(ep.id, node);
                  } else {
                    itemNodesRef.current.delete(ep.id);
                  }
                }}
                type="button"
                title={
                  selected
                    ? `${fullTitle}（再次点击立即播放）`
                    : `${fullTitle}${ep.overview ? `\n${ep.overview}` : ""}`
                }
                onClick={() => {
                  if (selected) {
                    onPlayEpisode(ep);
                  } else {
                    onSelectEpisode(ep);
                  }
                }}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  onPlayEpisode(ep);
                }}
                className={cn(
                  "relative inline-flex h-[36px] min-w-[68px] items-center justify-center overflow-hidden rounded-full border px-[18px] text-[13px] transition [font-variant-numeric:tabular-nums]",
                  selected
                    ? "border-[#F5F7FA] bg-[#F5F7FA] font-semibold text-[#0E1318]"
                    : "border-white/[0.12] bg-white/[0.04] font-medium text-[#F5F7FA] hover:border-white/[0.24] hover:bg-white/[0.08]",
                )}
              >
                <span>{epNum}</span>

                {/* Top-right `13px` watched checkmark badge (`29_series_episode_numbers.png`) */}
                {played && (
                  <span
                    className={cn(
                      "pointer-events-none absolute right-[7px] top-[5px] flex h-[13px] w-[13px] items-center justify-center rounded-full",
                      selected
                        ? "bg-[#0E1318] text-[#F5F7FA]"
                        : "bg-[#F5F7FA] text-[#0E1318]",
                    )}
                  >
                    <Check className="h-[8.5px] w-[8.5px]" strokeWidth={2.8} />
                  </span>
                )}

                {/* Inner-bottom `2.5px` progress bar when `positionTicks > 0` */}
                {posTicks > 0 && (
                  <span
                    className={cn(
                      "pointer-events-none absolute bottom-[3px] left-[12px] right-[12px] h-[2.5px] overflow-hidden rounded-full",
                      selected ? "bg-[#0E1318]/18" : "bg-white/20",
                    )}
                  >
                    <span
                      className={cn(
                        "block h-full rounded-full",
                        selected ? "bg-[#6C747E]" : "bg-white",
                      )}
                      style={{ width: `${progressPct}%` }}
                    />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <JumpEpisodeModal
        open={jumpModalOpen}
        episodes={episodes}
        onClose={() => setJumpModalOpen(false)}
        onJumpToEpisode={(targetEp) => {
          onSelectEpisode(targetEp);
        }}
      />
    </section>
  );
};
