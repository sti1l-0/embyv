import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Heart,
  MoreHorizontal,
  RefreshCw,
} from "lucide-react";
import { EmptyState, PosterCard } from "@/components/media";
import { onBrowseRefresh } from "@/components/shell/browseBridge";
import { cn } from "@/lib/format";
import { embyApi, resolvePosterUrl } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyItem, EmbySortBy, EmbySortOrder } from "@/types";

export interface CollectionDetailPageProps {
  collectionId: string;
  title?: string;
}

type ChildSortMode = "default" | "premiere_asc" | "premiere_desc" | "title_asc";

/**
 * Collection (BoxSet) Detail View (`32_collection_detail.png`)
 * Iteration 2 Wave 2 owner: `ui-detail` (`src/pages/Collections/**`).
 */
export const CollectionDetailPage: React.FC<CollectionDetailPageProps> = ({
  collectionId,
  title,
}) => {
  const { activeServer, pushRoute } = useAppStore();

  const [boxset, setBoxset] = useState<EmbyItem | null>(null);
  const [childItems, setChildItems] = useState<EmbyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [coverLoaded, setCoverLoaded] = useState(false);
  const [coverError, setCoverError] = useState(false);
  const [togglingFav, setTogglingFav] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [sortMode, setSortMode] = useState<ChildSortMode>("default");

  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const resolveSortParams = (
    mode: ChildSortMode,
  ): { sortBy?: EmbySortBy; sortOrder?: EmbySortOrder } => {
    switch (mode) {
      case "premiere_asc":
        return { sortBy: "PremiereDate", sortOrder: "Ascending" };
      case "premiere_desc":
        return { sortBy: "PremiereDate", sortOrder: "Descending" };
      case "title_asc":
        return { sortBy: "SortName", sortOrder: "Ascending" };
      default:
        return { sortBy: "PremiereDate", sortOrder: "Ascending" };
    }
  };

  const fetchCollectionData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const { sortBy, sortOrder } = resolveSortParams(sortMode);
        const [detailRes, childrenRes] = await Promise.all([
          embyApi.getItemDetail(collectionId),
          embyApi
            .getCollectionItems(collectionId, sortBy, sortOrder)
            .catch(() => ({ items: [] as EmbyItem[], totalRecordCount: 0, startIndex: 0 })),
        ]);
        setBoxset(detailRes);
        setChildItems(childrenRes.items ?? []);
      } catch (err) {
        if (!silent) {
          const msg =
            err && typeof err === "object" && "message" in err
              ? String((err as { message: unknown }).message)
              : "无法加载合集详情";
          setLoadError(msg);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [collectionId, sortMode],
  );

  useEffect(() => {
    setCoverLoaded(false);
    setCoverError(false);
    setOverviewExpanded(false);
    void fetchCollectionData();
  }, [fetchCollectionData]);

  useEffect(() => {
    return onBrowseRefresh(() => {
      void fetchCollectionData(true);
    });
  }, [fetchCollectionData]);

  useEffect(() => {
    if (!moreOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [moreOpen]);

  const officialRatingText = useMemo(() => {
    if (boxset?.officialRating) return boxset.officialRating;
    const uniqueRatings: string[] = [];
    for (const item of childItems) {
      if (item.officialRating && !uniqueRatings.includes(item.officialRating)) {
        uniqueRatings.push(item.officialRating);
      }
    }
    return uniqueRatings.slice(0, 2).join(" / ");
  }, [boxset?.officialRating, childItems]);

  const displayGenres = useMemo(() => {
    if (boxset?.genres && boxset.genres.length > 0) {
      return boxset.genres;
    }
    const counts = new Map<string, number>();
    for (const item of childItems) {
      for (const g of item.genres ?? []) {
        counts.set(g, (counts.get(g) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([g]) => g);
  }, [boxset?.genres, childItems]);

  const handleToggleFavorite = async () => {
    if (!boxset || togglingFav) return;
    const prev = boxset.userData;
    const nextFav = !prev.isFavorite;
    setTogglingFav(true);
    setBoxset((cur) =>
      cur ? { ...cur, userData: { ...cur.userData, isFavorite: nextFav } } : cur,
    );
    try {
      const updated = await embyApi.toggleFavorite(boxset.id, nextFav);
      setBoxset((cur) => (cur ? { ...cur, userData: updated } : cur));
    } catch {
      setBoxset((cur) => (cur ? { ...cur, userData: prev } : cur));
    } finally {
      setTogglingFav(false);
    }
  };

  const handleOpenChildItem = (item: EmbyItem) => {
    if (item.type === "Series") {
      pushRoute({ kind: "series-detail", seriesId: item.id });
    } else if (item.type === "BoxSet") {
      pushRoute({ kind: "collection-detail", collectionId: item.id, title: item.name });
    } else if (item.type === "Person") {
      pushRoute({ kind: "person-detail", personId: item.id, personName: item.name });
    } else {
      pushRoute({ kind: "movie-detail", itemId: item.id });
    }
  };

  if (loading) {
    return (
      <div className="min-h-full w-full bg-[#0B1118] px-9 pt-[76px] pb-12 text-[#F5F7FA]">
        <div className="grid grid-cols-[232px_minmax(0,1fr)] items-start gap-9">
          <div className="h-[348px] w-[232px] animate-pulse rounded-[16px] bg-[#161B22]" />
          <div className="space-y-4 pt-1">
            <div className="h-8 w-56 animate-pulse rounded-lg bg-white/[0.07]" />
            <div className="h-4 w-72 animate-pulse rounded bg-white/[0.05]" />
            <div className="flex gap-2.5 pt-1">
              <div className="h-9 w-9 animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-9 w-9 animate-pulse rounded-full bg-white/[0.06]" />
            </div>
          </div>
        </div>

        <div className="mt-8">
          <div className="mb-3.5 h-5 w-16 animate-pulse rounded bg-white/[0.06]" />
          <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="aspect-[2/3] w-full animate-pulse rounded-[12px] bg-[#161B22]"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError && !boxset) {
    return (
      <div className="flex min-h-[75vh] flex-col items-center justify-center bg-[#0B1118] px-8 pt-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FF5A5F]/15 text-[#FF5A5F]">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-[18px] font-bold text-[#F5F7FA]">无法加载合集详情</h2>
        <p className="mt-2 max-w-md text-[13px] text-white/60">{loadError}</p>
        <button
          type="button"
          onClick={() => void fetchCollectionData()}
          className="mt-5 inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.08] px-[26px] text-[13px] font-medium text-[#F5F7FA] transition hover:bg-white/[0.14]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重试
        </button>
      </div>
    );
  }

  const displayTitle = boxset?.name ?? title ?? "合集详情";
  const coverUrl =
    boxset && !coverError ? resolvePosterUrl(activeServer, boxset, 520) : undefined;
  const isFavorite = Boolean(boxset?.userData?.isFavorite);
  const overview = boxset?.overview?.trim() ?? "";
  const canToggleOverview = overview.length > 150;

  return (
    <div className="min-h-full w-full bg-[#0B1118] text-[#F5F7FA]">
      {/* Hero Split (`32_collection_detail.png`: 232×348 BoxSet cover + right title, rating/genres, two 36×36 circles) */}
      <section className="grid grid-cols-[232px_minmax(0,1fr)] items-start gap-9 px-9 pt-[76px]">
        {/* Left Cover (`232 × 348 px`, `rounded-[16px]`, `#161B22` slate + `56×56px` Clapperboard fallback) */}
        <div className="relative h-[348px] w-[232px] overflow-hidden rounded-[16px] border border-white/[0.06] bg-[#161B22] shadow-[0_12px_32px_rgba(0,0,0,0.38)]">
          {coverUrl ? (
            <>
              {!coverLoaded && (
                <div className="absolute inset-0 animate-pulse bg-[#1B222C]" />
              )}
              <img
                src={coverUrl}
                alt={displayTitle}
                onLoad={() => setCoverLoaded(true)}
                onError={() => setCoverError(true)}
                className={cn(
                  "h-full w-full object-cover transition-opacity duration-200",
                  coverLoaded ? "opacity-100" : "opacity-0",
                )}
              />
            </>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#161B22] text-white/45">
              <Clapperboard className="h-[56px] w-[56px]" strokeWidth={1.6} />
            </div>
          )}
        </div>

        {/* Right Metadata Column */}
        <div className="min-w-0 pt-1">
          <h1 className="text-[26px] font-bold leading-[1.28] text-[#F5F7FA]">
            {displayTitle}
          </h1>

          {(officialRatingText || displayGenres.length > 0) && (
            <div className="mt-[10px] flex flex-wrap items-center gap-x-[12px] gap-y-1.5 text-[13.5px] text-[#F5F7FA]">
              {officialRatingText && <span>{officialRatingText}</span>}
              {displayGenres.map((genre) => (
                <button
                  key={genre}
                  type="button"
                  onClick={() => pushRoute({ kind: "search", initialKeyword: genre })}
                  className="text-[#F5F7FA]/95 transition hover:text-white hover:underline underline-offset-4"
                >
                  {genre}
                </button>
              ))}
            </div>
          )}

          {/* Two True `36×36px` Circular Action Buttons (`32_collection_detail.png`) */}
          <div className="mt-[16px] flex items-center gap-[10px]">
            <button
              type="button"
              disabled={!boxset || togglingFav}
              onClick={() => void handleToggleFavorite()}
              title={isFavorite ? "取消收藏" : "收藏"}
              className={cn(
                "flex h-[36px] w-[36px] items-center justify-center rounded-full border transition",
                isFavorite
                  ? "border-white/[0.24] bg-white/[0.12] text-[#FF5A5F]"
                  : "border-white/[0.12] bg-white/[0.04] text-white/85 hover:border-white/[0.22] hover:bg-white/[0.09] hover:text-white",
              )}
            >
              <Heart
                className={cn("h-[15px] w-[15px]", isFavorite && "fill-[#FF5A5F] text-[#FF5A5F]")}
                strokeWidth={1.9}
              />
            </button>

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((prev) => !prev)}
                title="更多"
                className={cn(
                  "flex h-[36px] w-[36px] items-center justify-center rounded-full border transition",
                  moreOpen
                    ? "border-white/[0.26] bg-white/[0.12] text-white"
                    : "border-white/[0.12] bg-white/[0.04] text-white/85 hover:border-white/[0.22] hover:bg-white/[0.09] hover:text-white",
                )}
              >
                <MoreHorizontal className="h-[16px] w-[16px]" />
              </button>

              {moreOpen && (
                <div className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[172px] rounded-[14px] p-1.5">
                  {(
                    [
                      { key: "default", label: "按上映年份升序" },
                      { key: "premiere_desc", label: "按上映年份降序" },
                      { key: "title_asc", label: "按标题名称排序" },
                    ] as const
                  ).map((opt) => {
                    const selected = sortMode === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setSortMode(opt.key);
                          setMoreOpen(false);
                        }}
                        className={cn(
                          "flex h-[34px] w-full items-center justify-between rounded-[10px] px-3 text-left text-[12.5px] transition",
                          selected
                            ? "bg-white/[0.12] font-medium text-[#F5F7FA]"
                            : "text-white/80 hover:bg-white/[0.08] hover:text-white",
                        )}
                      >
                        <span>{opt.label}</span>
                        {selected && <Check className="h-3.5 w-3.5 text-[#F5F7FA]" />}
                      </button>
                    );
                  })}

                  <div className="my-1 border-t border-white/[0.08]" />

                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      void fetchCollectionData();
                    }}
                    className="flex h-[34px] w-full items-center gap-2 rounded-[10px] px-3 text-left text-[12.5px] text-[#F5F7FA] transition hover:bg-white/[0.08]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-white/75" />
                    <span>刷新</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Optional Overview */}
          {overview && (
            <div className="mt-[14px] max-w-[760px]">
              <p
                onClick={() => {
                  if (canToggleOverview) setOverviewExpanded((prev) => !prev);
                }}
                className={cn(
                  "text-[13px] leading-[1.65] text-white/[0.82]",
                  !overviewExpanded && "line-clamp-3",
                  canToggleOverview && "cursor-pointer",
                )}
              >
                {overview}
              </p>

              {canToggleOverview && (
                <button
                  type="button"
                  onClick={() => setOverviewExpanded((prev) => !prev)}
                  className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-white/60 transition hover:text-white"
                >
                  {overviewExpanded ? (
                    <>
                      <span>收起简介</span>
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      <span>展开全部</span>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* `项目` Child Items Wall (`32_collection_detail.png`) */}
      <section className="px-9 pt-[30px] pb-12">
        <h2 className="mb-[14px] text-[17px] font-bold text-[#F5F7FA]">项目</h2>

        {childItems.length === 0 ? (
          <EmptyState
            title="暂无数据"
            actionLabel="刷新"
            onAction={() => void fetchCollectionData()}
            className="min-h-[220px] py-10"
          />
        ) : (
          <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
            {childItems.map((item) => (
              <PosterCard
                key={item.id}
                item={item}
                server={activeServer}
                onClick={handleOpenChildItem}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
