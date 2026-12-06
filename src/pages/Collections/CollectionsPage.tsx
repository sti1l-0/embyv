import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Heart,
  LayoutGrid,
  ListFilter,
  RefreshCw,
  Rows3,
} from "lucide-react";
import { EmptyState } from "@/components/media";
import {
  onBrowseRefresh,
  useCollectionsTabBridge,
} from "@/components/shell/browseBridge";
import { cn } from "@/lib/format";
import { embyApi, resolveBackdropUrl, resolvePosterUrl } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import type {
  EmbyItem,
  EmbyServerAccount,
  EmbySortBy,
  EmbySortOrder,
} from "@/types";

export interface CollectionsPageProps {
  parentId?: string;
  title?: string;
}

const COLLECTION_SORT_OPTIONS: { key: EmbySortBy; label: string }[] = [
  { key: "DateCreated", label: "更新日期" },
  { key: "SortName", label: "标题" },
  { key: "CommunityRating", label: "IMDb评分" },
  { key: "CriticRating", label: "影评人评分" },
  { key: "ProductionYear", label: "出品年份" },
  { key: "PremiereDate", label: "首映日期" },
  { key: "OfficialRating", label: "官方评级" },
  { key: "DatePlayed", label: "播放日期" },
  { key: "Runtime", label: "播放时长" },
  { key: "Bitrate", label: "比特率" },
  { key: "Size", label: "大小" },
  { key: "Random", label: "随机" },
];

const BoxSetPosterCard: React.FC<{
  item: EmbyItem;
  server: EmbyServerAccount | null;
  onOpen: (item: EmbyItem) => void;
  onFavoriteToggled: (id: string, isFavorite: boolean) => void;
}> = ({ item, server, onOpen, onFavoriteToggled }) => {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const [toggling, setToggling] = useState(false);

  const isFav = Boolean(item.userData?.isFavorite);
  const posterUrl = !errored ? resolvePosterUrl(server, item, 420) : undefined;

  const handleToggleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (toggling) return;
    const next = !isFav;
    setToggling(true);
    onFavoriteToggled(item.id, next);
    try {
      const updated = await embyApi.toggleFavorite(item.id, next);
      onFavoriteToggled(item.id, updated.isFavorite);
    } catch {
      onFavoriteToggled(item.id, !next);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(item);
        }
      }}
      className="group flex cursor-pointer flex-col text-left outline-none"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[12px] border border-white/[0.06] bg-[#161B22] transition-all duration-200 ease-out group-hover:scale-[1.03] group-hover:border-white/[0.24] group-hover:shadow-[0_10px_24px_rgba(0,0,0,0.45)] group-focus-visible:border-white/50">
        {posterUrl ? (
          <>
            {!loaded && <div className="absolute inset-0 animate-pulse bg-[#1B222C]" />}
            <img
              src={posterUrl}
              alt={item.name}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={() => setErrored(true)}
              className={cn(
                "h-full w-full object-cover transition-opacity duration-200",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        ) : (
          /* Exact `31_collections_page.png` missing-cover fallback: `#161B22` + centered `28×28` Clapperboard */
          <div className="flex h-full w-full items-center justify-center bg-[#161B22] text-white/45">
            <Clapperboard className="h-[28px] w-[28px]" strokeWidth={1.65} />
          </div>
        )}

        {typeof item.childCount === "number" && item.childCount > 0 && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-[#F2F5F8]/95 px-1.5 text-[11px] font-semibold leading-none text-[#0E1318] shadow-[0_2px_6px_rgba(0,0,0,0.35)]">
            {item.childCount}
          </span>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 transition-opacity duration-150 group-hover:opacity-100">
          <button
            type="button"
            title={isFav ? "取消收藏" : "收藏"}
            onClick={(e) => void handleToggleFav(e)}
            className="pointer-events-auto absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/85 backdrop-blur-md transition hover:bg-black/75 hover:text-white"
          >
            <Heart
              className={cn("h-3.5 w-3.5", isFav && "fill-[#FF5A5F] text-[#FF5A5F]")}
            />
          </button>
        </div>
      </div>

      <div className="mt-2 line-clamp-2 text-[13.5px] font-medium leading-[1.38] text-[#F5F7FA]">
        {item.name}
      </div>
    </div>
  );
};

const BoxSetLandscapeCard: React.FC<{
  item: EmbyItem;
  server: EmbyServerAccount | null;
  onOpen: (item: EmbyItem) => void;
}> = ({ item, server, onOpen }) => {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  const thumbUrl = !errored
    ? resolveBackdropUrl(server, item, 520) ?? resolvePosterUrl(server, item, 420)
    : undefined;

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="group flex flex-col text-left outline-none"
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-[10px] border border-white/[0.06] bg-[#161B22] transition-all duration-200 group-hover:scale-[1.03] group-hover:border-white/[0.24] group-hover:shadow-[0_8px_20px_rgba(0,0,0,0.42)]">
        {thumbUrl ? (
          <>
            {!loaded && <div className="absolute inset-0 animate-pulse bg-[#1E2631]" />}
            <img
              src={thumbUrl}
              alt={item.name}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={() => setErrored(true)}
              className={cn(
                "h-full w-full object-cover transition-opacity duration-200",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#161B22] text-white/45">
            <Clapperboard className="h-7 w-7" strokeWidth={1.65} />
          </div>
        )}
      </div>

      <div className="mt-2 line-clamp-2 text-[13.5px] font-medium leading-[1.38] text-[#F5F7FA]">
        {item.name}
      </div>
      {typeof item.childCount === "number" && (
        <div className="mt-0.5 text-[12px] text-white/55">{item.childCount} 项目</div>
      )}
    </button>
  );
};

/**
 * Collections Library View (`31_collections_page.png`)
 * Iteration 2 Wave 2 owner: `ui-detail` (`src/pages/Collections/**`).
 */
export const CollectionsPage: React.FC<CollectionsPageProps> = ({ parentId }) => {
  const { activeServer, pushRoute } = useAppStore();

  const [activeTab] = useCollectionsTabBridge();

  const [sortBy, setSortBy] = useState<EmbySortBy>("DateCreated");
  const [sortOrder, setSortOrder] = useState<EmbySortOrder>("Descending");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const [items, setItems] = useState<EmbyItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  const fetchCollections = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await embyApi.getCollections({
          parentId,
          sortBy,
          sortOrder,
          startIndex: 0,
          limit: 200,
          isFavorite: activeTab === "favorites" ? true : undefined,
        });
        setItems(res.items ?? []);
        setTotalCount(res.totalRecordCount ?? res.items.length);
      } catch (err) {
        if (!silent) {
          const msg =
            err && typeof err === "object" && "message" in err
              ? String((err as { message: unknown }).message)
              : "无法加载合集列表";
          setLoadError(msg);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [parentId, sortBy, sortOrder, activeTab],
  );

  useEffect(() => {
    void fetchCollections();
  }, [fetchCollections]);

  useEffect(() => {
    return onBrowseRefresh(() => {
      void fetchCollections(true);
    });
  }, [fetchCollections]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [sortMenuOpen]);

  const displayedItems = useMemo(() => {
    if (activeTab === "favorites") {
      return items.filter((it) => Boolean(it.userData?.isFavorite));
    }
    return items;
  }, [items, activeTab]);

  const activeSortLabel =
    COLLECTION_SORT_OPTIONS.find((opt) => opt.key === sortBy)?.label ?? "更新日期";

  const handlePickSort = (nextKey: EmbySortBy) => {
    if (nextKey === sortBy && nextKey !== "Random") {
      setSortOrder((prev) => (prev === "Descending" ? "Ascending" : "Descending"));
    } else {
      setSortBy(nextKey);
      setSortOrder(nextKey === "SortName" ? "Ascending" : "Descending");
    }
    setSortMenuOpen(false);
  };

  const handleOpenCollection = (item: EmbyItem) => {
    pushRoute({
      kind: "collection-detail",
      collectionId: item.id,
      title: item.name,
    });
  };

  const handleFavoriteToggled = (id: string, isFavorite: boolean) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? { ...it, userData: { ...it.userData, isFavorite } }
          : it,
      ),
    );
  };

  const shownCount =
    activeTab === "favorites" ? displayedItems.length : Math.max(totalCount, displayedItems.length);

  return (
    <div className="min-h-full w-full bg-[#0B1118] px-9 pt-[72px] pb-12 text-[#F5F7FA]">
      {/* Sub-Header Toolbar (`31_collections_page.png`) */}
      <div className="mb-4 flex items-center justify-between">
        {/* Left: Sort Trigger Capsule */}
        <div ref={sortMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setSortMenuOpen((prev) => !prev)}
            className={cn(
              "inline-flex h-[36px] items-center gap-2 rounded-full border bg-white/[0.04] px-4 text-[13px] font-medium text-[#F5F7FA] transition",
              sortMenuOpen
                ? "border-white/[0.26] bg-white/[0.08]"
                : "border-white/[0.12] hover:border-white/[0.22] hover:bg-white/[0.07]",
            )}
          >
            <ListFilter className="h-3.5 w-3.5 text-white/75" />
            <span>{activeSortLabel}</span>
            {sortOrder === "Descending" ? (
              <ArrowDown className="h-3.5 w-3.5 text-white/75" />
            ) : (
              <ArrowUp className="h-3.5 w-3.5 text-white/75" />
            )}
          </button>

          {sortMenuOpen && (
            <div className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[152px] rounded-[14px] p-1.5">
              {COLLECTION_SORT_OPTIONS.map((opt) => {
                const active = opt.key === sortBy;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handlePickSort(opt.key)}
                    className={cn(
                      "flex h-[34px] w-full items-center justify-between rounded-[10px] px-3 text-[13px] transition",
                      active
                        ? "bg-white/[0.12] font-medium text-[#F5F7FA]"
                        : "text-white/80 hover:bg-white/[0.06] hover:text-white",
                    )}
                  >
                    <span>{opt.label}</span>
                    {active &&
                      opt.key !== "Random" &&
                      (sortOrder === "Descending" ? (
                        <ArrowDown className="h-3.5 w-3.5 text-[#F5F7FA]" />
                      ) : (
                        <ArrowUp className="h-3.5 w-3.5 text-[#F5F7FA]" />
                      ))}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Single `(⊞)` Grid/List Toggle Circle + `{N} 项目` */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setViewMode((prev) => (prev === "grid" ? "list" : "grid"))}
            title={viewMode === "grid" ? "切换为横向列表视图" : "切换为海报网格视图"}
            className="flex h-[36px] w-[36px] items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-white/85 transition hover:border-white/[0.24] hover:bg-white/[0.09] hover:text-white"
          >
            {viewMode === "grid" ? (
              <LayoutGrid className="h-4 w-4" />
            ) : (
              <Rows3 className="h-4 w-4" />
            )}
          </button>

          <span className="text-[12.5px] text-white/65 [font-variant-numeric:tabular-nums]">
            {shownCount} 项目
          </span>
        </div>
      </div>

      {/* Content Body */}
      {loading ? (
        <div className="grid grid-cols-7 gap-x-4 gap-y-[26px] pt-1">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <div key={n} className="space-y-2">
              <div className="aspect-[2/3] w-full animate-pulse rounded-[12px] bg-[#161B22]" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FF5A5F]/15 text-[#FF5A5F]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-[17px] font-bold text-[#F5F7FA]">无法加载合集列表</h3>
          <p className="mt-1.5 max-w-md text-[13px] text-white/55">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchCollections()}
            className="mt-4 inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.08] px-6 text-[13px] font-medium text-[#F5F7FA] transition hover:bg-white/[0.14]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
      ) : displayedItems.length === 0 ? (
        <EmptyState
          title="暂无数据"
          description={
            activeTab === "favorites"
              ? "在合集详情页点击心形按钮即可在此查看收藏的合集"
              : undefined
          }
          actionLabel="刷新"
          onAction={() => void fetchCollections()}
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-7 gap-x-4 gap-y-[26px] pt-1">
          {displayedItems.map((boxset) => (
            <BoxSetPosterCard
              key={boxset.id}
              item={boxset}
              server={activeServer}
              onOpen={handleOpenCollection}
              onFavoriteToggled={handleFavoriteToggled}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-6 gap-x-4 gap-y-6 pt-1">
          {displayedItems.map((boxset) => (
            <BoxSetLandscapeCard
              key={boxset.id}
              item={boxset}
              server={activeServer}
              onOpen={handleOpenCollection}
            />
          ))}
        </div>
      )}
    </div>
  );
};
