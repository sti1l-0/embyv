import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Filter, FilterX, LayoutGrid, Loader2, Rows3, X } from "lucide-react";
import {
  ContinueCard,
  EmptyState,
  GenreCollageCard,
  LandscapeCard,
  MpvLaunchErrorModal,
  PosterCard,
} from "@/components/media";
import { onBrowseRefresh } from "@/components/shell/browseBridge";
import {
  embyApi,
  mpvApi,
  resolveBackdropUrl,
  resolveLogoUrl,
  resolvePosterUrl,
} from "@/services";
import { cn } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type {
  EmbyCollectionType,
  EmbyFilterTag,
  EmbyItem,
  EmbyItemType,
  EmbySortBy,
  EmbySortOrder,
  LibrarySubTab,
} from "@/types";
import {
  DEFAULT_LIBRARY_FILTERS,
  hasActiveLibraryFilters,
  LibraryFilterModal,
  type LibraryFilterState,
} from "./LibraryFilterModal";
import { LibrarySortDropdown } from "./LibrarySortDropdown";

interface LibraryPageProps {
  libraryId: string;
  libraryName: string;
  collectionType: EmbyCollectionType;
  initialSubTab?: LibrarySubTab;
}

const PAGE_SIZE = 49; // 7 columns × 7 rows

const STANDARD_RATINGS = [
  "G",
  "PG",
  "PG-13",
  "R",
  "NC-17",
  "TV-Y",
  "TV-G",
  "TV-PG",
  "TV-14",
  "TV-MA",
  "NR",
];

/**
 * Library Browse Page (`08_movies_library_grid.png` – `16_tvshows_library_grid.png`):
 * - Synced with AppTitleBar 7-tab capsule (`全部 / 继续观看 / 收藏 / 类型 / 标签 / 合集 / 文件夹`)
 * - 12-item Sort Dropdown (`13`) + Asc/Desc toggle
 * - 7-col 2:3 Poster Grid (`08`, `16`) vs 6-col 16:9 List View (`15`)
 * - Centered Filter Modal (`14`) + active filter chips + infinite scroll pagination
 */
export const LibraryPage: React.FC<LibraryPageProps> = ({
  libraryId,
  collectionType,
  initialSubTab = "all",
}) => {
  const { activeServer, currentRoute, replaceRoute, pushRoute, settings } = useAppStore();

  const [subTab, setSubTab] = useState<LibrarySubTab>(initialSubTab);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [sortBy, setSortBy] = useState<EmbySortBy>("DateCreated");
  const [sortOrder, setSortOrder] = useState<EmbySortOrder>("Descending");
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);

  const [filters, setFilters] = useState<LibraryFilterState>(DEFAULT_LIBRARY_FILTERS);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const [items, setItems] = useState<EmbyItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [genres, setGenres] = useState<EmbyFilterTag[]>([]);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mpvError, setMpvError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSubTab(initialSubTab ?? "all");
  }, [initialSubTab]);

  // Reset pagination & filters when switching to a different library
  useEffect(() => {
    setFilters(DEFAULT_LIBRARY_FILTERS);
    setSortBy("DateCreated");
    setSortOrder("Descending");
  }, [libraryId]);

  useEffect(() => {
    return onBrowseRefresh(() => {
      setRefreshTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void mpvApi
      .onEpisodeEnded(() => {
        setRefreshTick((t) => t + 1);
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      unlisten?.();
    };
  }, []);

  const primaryItemTypes = useMemo<EmbyItemType[] | undefined>(() => {
    if (collectionType === "movies") return ["Movie"];
    if (collectionType === "tvshows") return ["Series"];
    if (collectionType === "boxsets") return ["BoxSet"];
    return undefined;
  }, [collectionType]);

  const includeTypeStr = useMemo(() => {
    if (collectionType === "movies") return "Movie";
    if (collectionType === "tvshows") return "Series";
    return undefined;
  }, [collectionType]);

  // Preload library genres for both the `类型` sub-tab and the Filter Modal (`14_movies_filter_panel.png`)
  useEffect(() => {
    if (!activeServer) return;
    void embyApi
      .getGenres(libraryId, includeTypeStr)
      .then(setGenres)
      .catch(() => setGenres([]));
  }, [activeServer, libraryId, includeTypeStr, refreshTick]);

  const buildItemsQuery = useCallback(
    (startIndex: number) => {
      const isPlayed =
        filters.playedState === "played"
          ? true
          : filters.playedState === "unplayed"
            ? false
            : undefined;

      return {
        parentId: libraryId,
        includeItemTypes:
          subTab === "collections"
            ? (["BoxSet"] as EmbyItemType[])
            : subTab === "folders"
              ? undefined
              : primaryItemTypes,
        sortBy: subTab === "folders" ? ("SortName" as EmbySortBy) : sortBy,
        sortOrder: subTab === "folders" ? ("Ascending" as EmbySortOrder) : sortOrder,
        startIndex,
        limit: PAGE_SIZE,
        recursive: subTab !== "folders",
        isFavorite: subTab === "favorites" ? true : filters.onlyFavorite ? true : undefined,
        isPlayed,
        genres: filters.genre ? [filters.genre] : undefined,
        tags: filters.tag ? [filters.tag] : undefined,
        years: filters.year ? [Number(filters.year)] : undefined,
        studios: filters.studio ? [filters.studio] : undefined,
        officialRatings: filters.officialRating ? [filters.officialRating] : undefined,
      };
    },
    [libraryId, subTab, primaryItemTypes, sortBy, sortOrder, filters],
  );

  // Main fetch effect when library, subTab, sort, or filters change
  useEffect(() => {
    if (!activeServer) return;

    let cancelled = false;

    const run = async () => {
      setLoading(true);
      setErrorMsg(null);

      try {
        if (subTab === "resume") {
          const resumeList = await embyApi.getResumeItems(60, libraryId);
          if (!cancelled) {
            setItems(resumeList);
            setTotalCount(resumeList.length);
          }
          return;
        }

        if (subTab === "genres") {
          const gList = await embyApi.getGenres(libraryId, includeTypeStr);
          if (!cancelled) {
            setGenres(gList);
            setTotalCount(gList.length);
          }
          return;
        }

        if (subTab === "tags") {
          // Fetch library items to aggregate tag counts & preview posters if needed
          const res = await embyApi.getItems({
            parentId: libraryId,
            includeItemTypes: primaryItemTypes,
            recursive: true,
            limit: 200,
            sortBy: "DateCreated",
            sortOrder: "Descending",
          });
          if (!cancelled) {
            setItems(res.items);
          }
          return;
        }

        if (subTab === "collections") {
          const colRes = await embyApi.getCollections({
            parentId: libraryId,
            sortBy,
            sortOrder,
            startIndex: 0,
            limit: PAGE_SIZE,
            isFavorite: filters.onlyFavorite ? true : undefined,
          });
          if (!cancelled) {
            setItems(colRes.items);
            setTotalCount(colRes.totalRecordCount);
          }
          return;
        }

        const res = await embyApi.getItems(buildItemsQuery(0));
        if (!cancelled) {
          setItems(res.items);
          setTotalCount(res.totalRecordCount);
        }
      } catch (err) {
        if (!cancelled) {
          const msg =
            typeof err === "object" && err !== null && "message" in err
              ? String((err as { message: unknown }).message)
              : String(err);
          setErrorMsg(msg || "加载媒体库失败");
          setItems([]);
          setTotalCount(0);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    activeServer,
    libraryId,
    subTab,
    includeTypeStr,
    primaryItemTypes,
    buildItemsQuery,
    refreshTick,
  ]);

  const canLoadMore =
    (subTab === "all" ||
      subTab === "favorites" ||
      subTab === "collections" ||
      subTab === "folders") &&
    items.length > 0 &&
    items.length < totalCount &&
    sortBy !== "Random";

  const handleLoadMore = useCallback(async () => {
    if (!activeServer || loading || loadingMore || !canLoadMore) return;
    setLoadingMore(true);
    try {
      const res = await embyApi.getItems(buildItemsQuery(items.length));
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        const appended = res.items.filter((i) => !seen.has(i.id));
        return [...prev, ...appended];
      });
      setTotalCount(res.totalRecordCount);
    } catch {
      // Ignore transient pagination error
    } finally {
      setLoadingMore(false);
    }
  }, [activeServer, loading, loadingMore, canLoadMore, buildItemsQuery, items.length]);

  // Infinite scroll IntersectionObserver
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !canLoadMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void handleLoadMore();
        }
      },
      { rootMargin: "320px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [canLoadMore, handleLoadMore]);

  // Derived filter metadata options from loaded items + server genres
  const derivedFilterOptions = useMemo(() => {
    const genreSet = new Set<string>(genres.map((g) => g.name));
    const tagSet = new Set<string>();
    const studioSet = new Set<string>();
    const yearSet = new Set<number>();
    const ratingSet = new Set<string>(STANDARD_RATINGS);

    for (const it of items) {
      for (const g of it.genres ?? []) genreSet.add(g);
      for (const t of it.tags ?? []) tagSet.add(t);
      for (const s of it.studios ?? []) studioSet.add(s);
      if (it.productionYear) yearSet.add(it.productionYear);
      if (it.officialRating) ratingSet.add(it.officialRating);
    }

    const currentYear = new Date().getFullYear();
    for (let y = currentYear; y >= 1985; y--) {
      yearSet.add(y);
    }

    return {
      genres: Array.from(genreSet).sort((a, b) => a.localeCompare(b, "zh-CN")),
      tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, "zh-CN")),
      studios: Array.from(studioSet).sort((a, b) => a.localeCompare(b, "zh-CN")),
      years: Array.from(yearSet).sort((a, b) => b - a),
      ratings: Array.from(ratingSet),
    };
  }, [genres, items]);

  // Aggregated tag cards for the `标签` sub-tab (`10_movies_library_tags.png`)
  const aggregatedTagCards = useMemo<EmbyFilterTag[]>(() => {
    const counts = new Map<string, number>();
    for (const it of items) {
      for (const t of it.tags ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, itemCount]) => ({
        id: name,
        name,
        itemCount,
      }));
  }, [items]);

  // Fallback posters per genre from currently cached items so `09_movies_library_genres.png` 2x2 collage looks great
  const genreFallbackMap = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!activeServer) return map;
    for (const it of items) {
      const url = resolvePosterUrl(activeServer, it, 240);
      if (!url) continue;
      for (const g of it.genres ?? []) {
        const list = map.get(g) ?? [];
        if (list.length < 4) {
          list.push(url);
          map.set(g, list);
        }
      }
    }
    return map;
  }, [activeServer, items]);

  const switchToAllWithFilter = (patch: Partial<LibraryFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setSubTab("all");
    if (currentRoute.kind === "library") {
      replaceRoute({ ...currentRoute, subTab: "all" });
    }
  };

  const handleQuickPlay = useCallback(
    async (rawItem: EmbyItem) => {
      if (!activeServer) return;
      try {
        const detail =
          rawItem.mediaSources && rawItem.mediaSources.length > 0
            ? rawItem
            : await embyApi.getItemDetail(rawItem.id);
        const source = detail.mediaSources?.[0];
        if (!source) {
          if (detail.type === "Series") {
            pushRoute({ kind: "series-detail", seriesId: detail.id });
          } else {
            pushRoute({ kind: "movie-detail", itemId: detail.id });
          }
          return;
        }

        const savedPref = settings.library.itemPreferences[detail.id];
        await mpvApi.play({
          itemId: detail.id,
          mediaSourceId: savedPref?.mediaSourceId ?? source.id,
          title:
            detail.type === "Episode" && detail.seriesName ? detail.seriesName : detail.name,
          subTitle:
            detail.type === "Episode"
              ? `S${detail.parentIndexNumber ?? 1}E${detail.indexNumber ?? 1} · ${detail.name}`
              : detail.productionYear
                ? String(detail.productionYear)
                : undefined,
          year: detail.productionYear,
          logoUrl: resolveLogoUrl(activeServer, detail),
          backdropUrl: resolveBackdropUrl(activeServer, detail),
          startPositionTicks: detail.userData?.playbackPositionTicks ?? 0,
          durationTicks: source.runTimeTicks ?? detail.runTimeTicks,
          audioStreamIndex:
            savedPref?.audioStreamIndex !== undefined
              ? savedPref.audioStreamIndex
              : source.defaultAudioStreamIndex,
          subtitleStreamIndex:
            savedPref?.subtitleStreamIndex !== undefined
              ? savedPref.subtitleStreamIndex
              : source.defaultSubtitleStreamIndex,
          seriesId: detail.seriesId,
          seasonId: detail.seasonId,
        });
      } catch (err) {
        const msg =
          typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : String(err);
        setMpvError(msg || "启动 mpv 失败，请在设置中检查 mpv.exe 路径");
      }
    },
    [activeServer, pushRoute, settings.library.itemPreferences],
  );

  const showFullToolbar =
    subTab === "all" ||
    subTab === "favorites" ||
    subTab === "collections" ||
    subTab === "folders";

  const displayedCount =
    subTab === "genres"
      ? genres.length
      : subTab === "tags"
        ? aggregatedTagCards.length
        : totalCount;

  const filtersActive = hasActiveLibraryFilters(filters);

  return (
    <div className="min-h-screen w-full bg-[#0B1118] px-9 pb-14 pt-[72px]">
      {/* Sub-Header Toolbar (`08_movies_library_grid.png`, `09_movies_library_genres.png`) */}
      <div className="mb-4 flex min-h-[40px] flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {showFullToolbar && (
            <LibrarySortDropdown
              collectionType={collectionType}
              sortBy={sortBy}
              sortOrder={sortOrder}
              open={sortDropdownOpen}
              onToggleOpen={() => setSortDropdownOpen((o) => !o)}
              onClose={() => setSortDropdownOpen(false)}
              onSelectSort={(nextBy, nextOrder) => {
                setSortBy(nextBy);
                setSortOrder(nextOrder);
              }}
            />
          )}

          {/* Active Filter Pills */}
          {showFullToolbar && filtersActive && (
            <div className="flex flex-wrap items-center gap-1.5">
              {filters.playedState !== "any" && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  {filters.playedState === "played" ? "已播放" : "未播放"}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, playedState: "any" }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {filters.onlyFavorite && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  仅收藏
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, onlyFavorite: false }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {filters.genre && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  类型: {filters.genre}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, genre: "" }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {filters.tag && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  标签: {filters.tag}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, tag: "" }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {filters.year && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  {filters.year}年
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, year: "" }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {filters.studio && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  {filters.studio}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, studio: "" }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {filters.officialRating && (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[#363D46] px-3 text-xs text-white">
                  {filters.officialRating}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, officialRating: "" }))}
                    className="text-white/70 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right Controls: 3-icon View/Filter Capsule + Total Count (`08_movies_library_grid.png`) */}
        <div className="ml-auto flex items-center gap-3">
          {showFullToolbar && (
            <div className="inline-flex h-[36px] items-center gap-0.5 rounded-full border border-white/[0.12] bg-white/[0.04] p-1">
              <button
                type="button"
                title={viewMode === "grid" ? "切换为横版列表视图" : "切换为海报网格视图"}
                onClick={() => setViewMode((m) => (m === "grid" ? "list" : "grid"))}
                className={cn(
                  "flex h-7 w-8 items-center justify-center rounded-full transition",
                  viewMode === "list"
                    ? "bg-[#434A54] text-white"
                    : "text-white/80 hover:bg-white/[0.08] hover:text-white",
                )}
              >
                {viewMode === "grid" ? (
                  <LayoutGrid className="h-3.5 w-3.5" />
                ) : (
                  <Rows3 className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                title="筛选"
                onClick={() => setFilterModalOpen(true)}
                className={cn(
                  "flex h-7 w-8 items-center justify-center rounded-full transition",
                  filtersActive
                    ? "bg-[#434A54] text-white"
                    : "text-white/80 hover:bg-white/[0.08] hover:text-white",
                )}
              >
                <Filter className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title="清空筛选"
                disabled={!filtersActive}
                onClick={() => setFilters(DEFAULT_LIBRARY_FILTERS)}
                className="flex h-7 w-8 items-center justify-center rounded-full text-white/75 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 transition"
              >
                <FilterX className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <span className="text-[12.5px] text-white/65 tabular-nums">
            {displayedCount} 项目
          </span>
        </div>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div className="mb-4 flex items-center justify-between rounded-[12px] border border-[#FF5A5F]/30 bg-[#FF5A5F]/12 px-4 py-2.5 text-xs text-[#FF8084]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="rounded-full bg-white/10 px-3 py-1 text-white hover:bg-white/20"
          >
            重试
          </button>
        </div>
      )}

      {/* Main Content Body */}
      {loading ? (
        <div className="grid grid-cols-7 gap-x-4 gap-y-[26px] pt-1">
          {Array.from({ length: 14 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[2/3] w-full animate-pulse rounded-[12px] bg-white/[0.05]" />
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.05]" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : subTab === "genres" ? (
        /* Genres 7-Col 2x2 Collage Grid (`09_movies_library_genres.png`) */
        genres.length === 0 ? (
          <EmptyState
            title="暂无类型数据"
            actionLabel="刷新"
            onAction={() => setRefreshTick((t) => t + 1)}
          />
        ) : (
          <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
            {genres.map((g) => (
              <GenreCollageCard
                key={g.id || g.name}
                tag={g}
                server={activeServer}
                variant="genre"
                fallbackPosters={genreFallbackMap.get(g.name)}
                onClick={(clicked) => switchToAllWithFilter({ genre: clicked.name })}
              />
            ))}
          </div>
        )
      ) : subTab === "tags" ? (
        /* Tags 7-Col Grid (`10_movies_library_tags.png`) */
        aggregatedTagCards.length === 0 ? (
          <EmptyState
            title="暂无标签数据"
            actionLabel="刷新"
            onAction={() => setRefreshTick((t) => t + 1)}
          />
        ) : (
          <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
            {aggregatedTagCards.map((t) => (
              <GenreCollageCard
                key={t.id}
                tag={t}
                server={activeServer}
                variant="tag"
                onClick={(clicked) => switchToAllWithFilter({ tag: clicked.name })}
              />
            ))}
          </div>
        )
      ) : subTab === "resume" ? (
        /* Library Continue Watching Grid */
        items.length === 0 ? (
          <EmptyState
            title="暂无继续观看记录"
            actionLabel="刷新"
            onAction={() => setRefreshTick((t) => t + 1)}
          />
        ) : (
          <div className="grid grid-cols-5 gap-x-5 gap-y-6">
            {items.map((item) => (
              <ContinueCard
                key={item.id}
                item={item}
                server={activeServer}
                fluid
                onPlay={(it) => void handleQuickPlay(it)}
              />
            ))}
          </div>
        )
      ) : items.length === 0 ? (
        <EmptyState
          title="暂无数据"
          description={filtersActive ? "当前筛选条件下没有匹配的项目" : undefined}
          actionLabel={filtersActive ? "清空筛选" : "刷新"}
          onAction={() =>
            filtersActive
              ? setFilters(DEFAULT_LIBRARY_FILTERS)
              : setRefreshTick((t) => t + 1)
          }
        />
      ) : viewMode === "list" || subTab === "folders" ? (
        /* 6-Column 16:9 Landscape View (`15_movies_list_view.png`, `12_movies_library_folders.png`) */
        <div className="grid grid-cols-6 gap-x-4 gap-y-6">
          {items.map((item) => (
            <LandscapeCard key={item.id} item={item} server={activeServer} />
          ))}
        </div>
      ) : (
        /* 7-Column 2:3 Poster Wall (`08_movies_library_grid.png`, `16_tvshows_library_grid.png`) */
        <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
          {items.map((item) => (
            <PosterCard
              key={item.id}
              item={item}
              server={activeServer}
              onQuickPlay={(it) => void handleQuickPlay(it)}
              onFavoriteChanged={(target, fav) => {
                if (subTab === "favorites" && !fav) {
                  setItems((prev) => prev.filter((p) => p.id !== target.id));
                  setTotalCount((c) => Math.max(0, c - 1));
                }
              }}
            />
          ))}
        </div>
      )}

      {/* Infinite Scroll Sentinel & Load More Button */}
      {canLoadMore && (
        <div ref={sentinelRef} className="mt-10 flex items-center justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.05] px-6 text-xs font-medium text-white/80 hover:bg-white/[0.10] hover:text-white disabled:opacity-50 transition"
          >
            {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {loadingMore
                ? "正在加载更多..."
                : `加载更多 (${items.length} / ${totalCount})`}
            </span>
          </button>
        </div>
      )}

      <LibraryFilterModal
        open={filterModalOpen}
        filters={filters}
        availableGenres={derivedFilterOptions.genres}
        availableTags={derivedFilterOptions.tags}
        availableYears={derivedFilterOptions.years}
        availableStudios={derivedFilterOptions.studios}
        availableRatings={derivedFilterOptions.ratings}
        onChange={setFilters}
        onReset={() => setFilters(DEFAULT_LIBRARY_FILTERS)}
        onClose={() => setFilterModalOpen(false)}
      />

      <MpvLaunchErrorModal errorMessage={mpvError} onClose={() => setMpvError(null)} />
    </div>
  );
};
