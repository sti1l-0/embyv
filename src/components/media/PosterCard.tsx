import React, { useState } from "react";
import { Check, Clapperboard, Film, Heart, Play, User } from "lucide-react";
import { embyApi, resolvePosterUrl } from "@/services";
import { cn, formatBitrate } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyItem, EmbyServerAccount } from "@/types";

export interface PosterCardProps {
  item: EmbyItem;
  server: EmbyServerAccount | null;
  onClick?: (item: EmbyItem) => void;
  onQuickPlay?: (item: EmbyItem) => void;
  onFavoriteChanged?: (item: EmbyItem, isFavorite: boolean) => void;
  /** Show bottom-left 1080P & Mbps badges (`34_search_results.png`) */
  showTechBadges?: boolean;
}

function getResolutionBadge(item: EmbyItem): string | null {
  const stream = item.mediaSources?.[0]?.mediaStreams?.find((s) => s.type === "Video");
  const w = item.width ?? stream?.width ?? 0;
  const h = item.height ?? stream?.height ?? 0;
  if (w >= 3800 || h >= 2100) return "4K";
  if (w >= 2500 || h >= 1400) return "2K";
  if (w >= 1800 || h >= 1000) return "1080P";
  if (w >= 1200 || h >= 700) return "720P";
  if (w > 0 || h > 0) return `${h || w}P`;
  return null;
}

function formatItemYearLine(item: EmbyItem): string {
  if (item.type === "Series") {
    if (item.productionYear) {
      if (item.endDate) {
        const endYear = new Date(item.endDate).getFullYear();
        if (!Number.isNaN(endYear) && endYear > item.productionYear) {
          return `${item.productionYear}-${endYear}`;
        }
        return String(item.productionYear);
      }
      return `${item.productionYear}-现在`;
    }
    return "—";
  }
  if (item.type === "Episode") {
    const s = item.parentIndexNumber ?? 1;
    const e = item.indexNumber ?? 1;
    return `S${s}E${e}${item.seriesName ? ` · ${item.seriesName}` : ""}`;
  }
  if (item.type === "Person") {
    return "演职人员";
  }
  if (item.type === "BoxSet") {
    return item.childCount
      ? `${item.childCount} 部项目`
      : item.productionYear
        ? String(item.productionYear)
        : "";
  }
  return item.productionYear ? String(item.productionYear) : "—";
}

/**
 * Standard 2:3 Poster Card (`01_home.png`, `08_movies_library_grid.png`, `16_tvshows_library_grid.png`, `34_search_results.png`)
 */
export const PosterCard: React.FC<PosterCardProps> = ({
  item,
  server,
  onClick,
  onQuickPlay,
  onFavoriteChanged,
  showTechBadges = false,
}) => {
  const { pushRoute } = useAppStore();
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [isFavorite, setIsFavorite] = useState<boolean>(Boolean(item.userData?.isFavorite));
  const [togglingFav, setTogglingFav] = useState(false);

  const posterUrl = !imgError ? resolvePosterUrl(server, item, 400) : undefined;

  // TV Series episode count badge (`16_tvshows_library_grid.png`: top-right off-white pill)
  const episodeCountBadge =
    item.type === "Series"
      ? (item.recursiveItemCount ?? item.userData?.unplayedItemCount ?? item.childCount ?? null)
      : null;

  const isPlayed = Boolean(item.userData?.played);

  const resolutionLabel = showTechBadges ? getResolutionBadge(item) : null;
  const rawBitrate = item.bitrate ?? item.mediaSources?.[0]?.bitrate;
  const bitrateLabel =
    showTechBadges && rawBitrate && rawBitrate > 0 ? formatBitrate(rawBitrate) : null;

  const handleCardClick = () => {
    if (onClick) {
      onClick(item);
      return;
    }
    if (item.type === "Person") {
      pushRoute({
        kind: "person-detail",
        personId: item.id,
        personName: item.name,
      });
    } else if (item.type === "BoxSet") {
      pushRoute({
        kind: "collection-detail",
        collectionId: item.id,
        title: item.name,
        collectionName: item.name,
      });
    } else if (item.type === "Series") {
      pushRoute({ kind: "series-detail", seriesId: item.id });
    } else if (item.type === "Episode") {
      if (item.seriesId) {
        pushRoute({
          kind: "series-detail",
          seriesId: item.seriesId,
          initialSeasonId: item.seasonId,
          initialEpisodeId: item.id,
        });
      } else {
        pushRoute({ kind: "movie-detail", itemId: item.id });
      }
    } else if (item.type === "Folder") {
      pushRoute({
        kind: "library",
        libraryId: item.id,
        libraryName: item.name,
        collectionType: "mixed",
      });
    } else {
      pushRoute({ kind: "movie-detail", itemId: item.id });
    }
  };

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (togglingFav) return;
    const next = !isFavorite;
    setIsFavorite(next);
    setTogglingFav(true);
    try {
      const updated = await embyApi.toggleFavorite(item.id, next);
      setIsFavorite(updated.isFavorite);
      onFavoriteChanged?.(item, updated.isFavorite);
    } catch {
      setIsFavorite(!next);
    } finally {
      setTogglingFav(false);
    }
  };

  const handleQuickPlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    onQuickPlay?.(item);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleCardClick();
        }
      }}
      className="group flex cursor-pointer flex-col text-left outline-none"
    >
      {/* 2:3 Poster Frame (`border-radius: 12px`, hover scale 1.03) */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[12px] border border-white/[0.06] bg-[#161C24] transition-all duration-200 ease-out group-hover:scale-[1.03] group-hover:border-white/[0.24] group-hover:shadow-[0_10px_24px_rgba(0,0,0,0.45)] group-focus-visible:border-white/50">
        {posterUrl ? (
          <>
            {!imgLoaded && <div className="absolute inset-0 animate-pulse bg-[#1B222C]" />}
            <img
              src={posterUrl}
              alt={item.name}
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgError(true)}
              className={cn(
                "h-full w-full object-cover transition-opacity duration-200",
                imgLoaded ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        ) : item.type === "BoxSet" ? (
          /* BoxSet / Collection Clapperboard Placeholder (`31_collections_page.png`) */
          <div className="flex h-full w-full items-center justify-center bg-[#161B22] text-white/45 group-hover:text-white/65 transition">
            <Clapperboard className="h-7 w-7 stroke-[1.75]" />
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C232D] to-[#12171F] p-3 text-center text-white/30">
            {item.type === "Person" ? (
              <User className="h-9 w-9 stroke-[1.5]" />
            ) : (
              <Film className="h-9 w-9 stroke-[1.5]" />
            )}
            <span className="line-clamp-2 text-[11px] text-white/40">{item.name}</span>
          </div>
        )}

        {/* Top-Right Badge: Series Episode Count (`16_tvshows_library_grid.png`) OR Watched Checkmark */}
        {episodeCountBadge !== null && episodeCountBadge > 0 ? (
          <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-[#F2F5F8]/95 px-1.5 text-[11px] font-semibold leading-none text-[#0E1318] shadow-[0_2px_6px_rgba(0,0,0,0.35)]">
            {episodeCountBadge}
          </span>
        ) : isPlayed ? (
          <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex h-[20px] w-[20px] items-center justify-center rounded-full bg-[#F5F7FA] text-[#0E1318] shadow-[0_2px_6px_rgba(0,0,0,0.35)]">
            <Check className="h-3 w-3 stroke-[2.75]" />
          </span>
        ) : null}

        {/* Bottom-Left Search Tech Badges (`34_search_results.png`: 1080P + 6.6 Mbps) */}
        {showTechBadges && (resolutionLabel || bitrateLabel) && (
          <div className="pointer-events-none absolute bottom-2 left-2 flex flex-col items-start gap-1">
            {resolutionLabel && (
              <span className="rounded-[6px] bg-[#0C1014]/82 px-1.5 py-[3px] text-[10.5px] font-semibold leading-none text-[#F5F7FA] backdrop-blur-xs">
                {resolutionLabel}
              </span>
            )}
            {bitrateLabel && (
              <span className="rounded-[6px] bg-[#0C1014]/82 px-1.5 py-[3px] text-[10.5px] font-semibold leading-none text-[#F5F7FA] backdrop-blur-xs tabular-nums">
                {bitrateLabel}
              </span>
            )}
          </div>
        )}

        {/* Flush Bottom Progress Bar if partially watched */}
        {item.userData?.playbackPositionTicks > 0 && item.runTimeTicks && item.runTimeTicks > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3.5px] bg-white/25">
            <div
              className="h-full rounded-r-full bg-white"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(
                    4,
                    item.userData.playedPercentage ??
                      (item.userData.playbackPositionTicks / item.runTimeTicks) * 100,
                  ),
                )}%`,
              }}
            />
          </div>
        )}

        {/* Quick Hover Action Overlay (Favorite toggle + optional Quick Play) */}
        {item.type !== "Person" && (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-0 transition-opacity duration-150 group-hover:opacity-100">
            <button
              type="button"
              title={isFavorite ? "取消收藏" : "收藏"}
              onClick={(e) => void handleToggleFavorite(e)}
              className="pointer-events-auto absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white/85 backdrop-blur-md border border-white/15 hover:bg-black/75 hover:text-white transition"
            >
              <Heart
                className={cn(
                  "h-3.5 w-3.5 transition",
                  isFavorite && "fill-[#FF5A5F] text-[#FF5A5F]",
                )}
              />
            </button>

            {onQuickPlay && (item.type === "Movie" || item.type === "Episode" || item.type === "Video") && (
              <button
                type="button"
                title="立即播放"
                onClick={handleQuickPlay}
                className="pointer-events-auto absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-[#F5F7FA] text-[#0E1318] shadow-lg hover:scale-105 hover:bg-white transition"
              >
                <Play className="h-3.5 w-3.5 fill-current translate-x-[0.5px]" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Static Title & Year below Poster (`08_movies_library_grid.png`: 2-line clamp title + year) */}
      <div className="mt-2 line-clamp-2 text-[13.5px] font-medium leading-[1.38] text-[#F5F7FA]">
        {item.name}
      </div>
      <div className="mt-0.5 truncate text-[12px] text-white/60">
        {formatItemYearLine(item)}
      </div>
    </div>
  );
};
