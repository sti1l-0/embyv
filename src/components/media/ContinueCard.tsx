import React, { useState } from "react";
import { Film, Play } from "lucide-react";
import { resolveBackdropUrl, resolvePosterUrl } from "@/services";
import { cn } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyItem, EmbyServerAccount } from "@/types";

export interface ContinueCardProps {
  item: EmbyItem;
  server: EmbyServerAccount | null;
  /** Fixed `236x133px` on Home horizontal strip (`01_home.png`), or `fluid` inside a grid (`08` resume sub-tab) */
  fluid?: boolean;
  onPlay?: (item: EmbyItem) => void;
  onClick?: (item: EmbyItem) => void;
}

/**
 * 16:9 Continue Watching Card (`01_home.png`, `04_aggregate_continue.png`)
 * Displays backdrop/thumb, flush 3.5px bottom white progress bar, Series/Movie title, and `SxEy - EpisodeName` subtitle.
 */
export const ContinueCard: React.FC<ContinueCardProps> = ({
  item,
  server,
  fluid = false,
  onPlay,
  onClick,
}) => {
  const { pushRoute } = useAppStore();
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const imageUrl = !imgError
    ? resolveBackdropUrl(server, item, 640) ?? resolvePosterUrl(server, item, 480)
    : undefined;

  const progressPct = (() => {
    if (typeof item.userData?.playedPercentage === "number" && item.userData.playedPercentage > 0) {
      return Math.min(100, Math.max(4, item.userData.playedPercentage));
    }
    if (item.userData?.playbackPositionTicks > 0 && item.runTimeTicks && item.runTimeTicks > 0) {
      return Math.min(
        100,
        Math.max(4, (item.userData.playbackPositionTicks / item.runTimeTicks) * 100),
      );
    }
    return 0;
  })();

  const primaryTitle =
    item.type === "Episode" && item.seriesName ? item.seriesName : item.name;

  const subtitle = (() => {
    if (item.type === "Episode") {
      const s = item.parentIndexNumber ?? 1;
      const e = item.indexNumber ?? 1;
      return `S${s}E${e} - ${item.name}`;
    }
    return item.productionYear ? String(item.productionYear) : "";
  })();

  const handleCardOpen = () => {
    if (onClick) {
      onClick(item);
      return;
    }
    if (item.type === "Episode" && item.seriesId) {
      pushRoute({
        kind: "series-detail",
        seriesId: item.seriesId,
        initialSeasonId: item.seasonId,
        initialEpisodeId: item.id,
      });
    } else if (item.type === "Series") {
      pushRoute({ kind: "series-detail", seriesId: item.id });
    } else {
      pushRoute({ kind: "movie-detail", itemId: item.id });
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleCardOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleCardOpen();
        }
      }}
      className={cn(
        "group flex cursor-pointer flex-col text-left outline-none",
        fluid ? "w-full" : "w-[236px] shrink-0",
      )}
    >
      {/* 16:9 Rounded Frame (`236x133px` on Home) */}
      <div
        className={cn(
          "relative overflow-hidden rounded-[12px] border border-white/[0.08] bg-[#181E26] transition-all duration-200 ease-out group-hover:scale-[1.025] group-hover:border-white/[0.24] group-hover:shadow-[0_10px_24px_rgba(0,0,0,0.45)]",
          fluid ? "aspect-video w-full" : "h-[133px] w-[236px]",
        )}
      >
        {imageUrl ? (
          <>
            {!imgLoaded && <div className="absolute inset-0 animate-pulse bg-[#1E2530]" />}
            <img
              src={imageUrl}
              alt={primaryTitle}
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgError(true)}
              className={cn(
                "h-full w-full object-cover transition-opacity duration-200",
                imgLoaded ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1F2631] to-[#141920] text-white/30">
            <Film className="h-8 w-8 stroke-[1.5]" />
          </div>
        )}

        {/* Hover Direct Resume Play Button */}
        {onPlay && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
            <button
              type="button"
              title="继续播放"
              onClick={(e) => {
                e.stopPropagation();
                onPlay(item);
              }}
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#F5F7FA] text-[#0E1318] shadow-xl hover:scale-105 hover:bg-white transition"
            >
              <Play className="h-4 w-4 fill-current translate-x-[0.5px]" />
            </button>
          </div>
        )}

        {/* Flush 3.5px White Progress Bar (`01_home.png`) */}
        {progressPct > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3.5px] bg-black/35">
            <div
              className="h-full rounded-r-full bg-[#FFFFFF] shadow-[0_0_6px_rgba(255,255,255,0.5)]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Title & SxEy Subtitle */}
      <div className="mt-2 truncate text-[13.5px] font-medium leading-snug text-[#F5F7FA]">
        {primaryTitle}
      </div>
      {subtitle && (
        <div className="mt-0.5 truncate text-[12px] text-white/60">{subtitle}</div>
      )}
    </div>
  );
};
