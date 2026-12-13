import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import {
  ContinueCard,
  EmptyState,
  LibraryEntryCard,
  MpvLaunchErrorModal,
  PosterCard,
} from "@/components/media";
import { EmbyvAppIcon } from "@/components/shell/EmbyBrandIcon";
import { onBrowseRefresh } from "@/components/shell/browseBridge";
import {
  embyApi,
  mpvApi,
  resolveBackdropUrl,
  resolveLogoUrl,
  resolvePosterUrl,
} from "@/services";
import { useHorizontalWheel } from "@/lib/useHorizontalWheel";
import { useAppStore } from "@/stores/AppStore";
import { HomeHeroCarousel } from "./HomeHeroCarousel";
import type {
  EmbyItem,
  EmbyLibraryView,
  HomeHeroSource,
  TopTabKey,
} from "@/types";

const MAX_HERO_ITEMS = 8;

function hasHeroBackdrop(item: EmbyItem): boolean {
  if (item.type !== "Movie" && item.type !== "Series") return false;
  return (
    (item.backdropImageTags?.length ?? 0) > 0 ||
    (item.parentBackdropImageTags?.length ?? 0) > 0
  );
}

function dedupeHeroItems(candidates: EmbyItem[], max = MAX_HERO_ITEMS): EmbyItem[] {
  const seen = new Set<string>();
  const result: EmbyItem[] = [];
  for (const item of candidates) {
    if (!hasHeroBackdrop(item) || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
    if (result.length >= max) break;
  }
  return result;
}

function interleaveLatestSections(sections: LibraryLatestSection[]): EmbyItem[] {
  const interleaved: EmbyItem[] = [];
  const maxLen = sections.reduce((acc, s) => Math.max(acc, s.items.length), 0);
  for (let i = 0; i < maxLen; i += 1) {
    for (const sec of sections) {
      if (sec.items[i]) interleaved.push(sec.items[i]);
    }
  }
  return interleaved;
}

interface HomePageProps {
  topTab?: TopTabKey;
}

interface LibraryLatestSection {
  view: EmbyLibraryView;
  items: EmbyItem[];
}

/**
 * Home & Favorites Page (`01_home.png`, `02_home_scrolled.png`, `03_favorites_empty.png`)
 */
export const HomePage: React.FC<HomePageProps> = ({ topTab = "home" }) => {
  const { activeServer, settings, setAddServerOpen, pushRoute } = useAppStore();

  const [views, setViews] = useState<EmbyLibraryView[]>([]);
  const [resumeItems, setResumeItems] = useState<EmbyItem[]>([]);
  const [latestSections, setLatestSections] = useState<LibraryLatestSection[]>([]);
  const [favoriteItems, setFavoriteItems] = useState<EmbyItem[]>([]);
  const [heroFetchedItems, setHeroFetchedItems] = useState<EmbyItem[]>([]);
  const [activeHeroItem, setActiveHeroItem] = useState<EmbyItem | null>(null);

  const heroSource: HomeHeroSource = settings.library.homeHeroSource ?? "mixed";

  const [loadingHome, setLoadingHome] = useState(false);
  const [loadingFavorites, setLoadingFavorites] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [mpvError, setMpvError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    return onBrowseRefresh(() => {
      setRefreshTick((t) => t + 1);
    });
  }, []);

  // Re-fetch resume & played badges automatically whenever an mpv session finishes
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

  const loadHomeData = useCallback(async () => {
    if (!activeServer) {
      setViews([]);
      setResumeItems([]);
      setLatestSections([]);
      return;
    }

    setLoadingHome(true);
    setHomeError(null);

    try {
      const [loadedViews, loadedResume] = await Promise.all([
        embyApi.getViews(),
        embyApi.getResumeItems(20).catch(() => [] as EmbyItem[]),
      ]);

      setViews(loadedViews);
      setResumeItems(loadedResume);

      // Fetch Latest items for each browsable media library (Movies, TV shows, etc., skipping BoxSets row on Home per `01_home.png`)
      const rowCandidateViews = loadedViews.filter(
        (v) => v.collectionType !== "boxsets" && v.collectionType !== "playlists",
      );

      const sectionResults = await Promise.all(
        rowCandidateViews.map(async (view) => {
          const includeType =
            view.collectionType === "movies"
              ? "Movie"
              : view.collectionType === "tvshows"
                ? "Series"
                : undefined;
          try {
            const items = await embyApi.getLatestItems(view.id, includeType, 14);
            return { view, items };
          } catch {
            return { view, items: [] as EmbyItem[] };
          }
        }),
      );

      setLatestSections(sectionResults.filter((sec) => sec.items.length > 0));
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      setHomeError(msg || "加载首页数据失败，请检查 Emby 服务器连接状态");
    } finally {
      setLoadingHome(false);
    }
  }, [activeServer]);

  const loadFavoritesData = useCallback(async () => {
    if (!activeServer) {
      setFavoriteItems([]);
      return;
    }

    setLoadingFavorites(true);
    try {
      const res = await embyApi.getItems({
        recursive: true,
        isFavorite: true,
        includeItemTypes: ["Movie", "Series", "Episode", "BoxSet", "Video"],
        sortBy: "DateCreated",
        sortOrder: "Descending",
        limit: 100,
      });
      setFavoriteItems(res.items);
    } catch {
      setFavoriteItems([]);
    } finally {
      setLoadingFavorites(false);
    }
  }, [activeServer]);

  useEffect(() => {
    void loadHomeData();
  }, [loadHomeData, refreshTick]);

  useEffect(() => {
    if (topTab === "favorites") {
      void loadFavoritesData();
    }
  }, [topTab, loadFavoritesData, refreshTick]);

  // Load dedicated Hero Carousel pool when source requires an Emby query (`mixed`, `topRated`, `random`, `favorites`)
  useEffect(() => {
    if (!activeServer || heroSource === "off" || heroSource === "latest") {
      setHeroFetchedItems([]);
      return;
    }

    let cancelled = false;
    const fetchHeroPool = async () => {
      try {
        if (heroSource === "topRated" || heroSource === "mixed") {
          const res = await embyApi.getItems({
            recursive: true,
            includeItemTypes: ["Movie", "Series"],
            sortBy: "CommunityRating",
            sortOrder: "Descending",
            limit: 24,
          });
          if (!cancelled) setHeroFetchedItems(res.items);
        } else if (heroSource === "random") {
          const res = await embyApi.getItems({
            recursive: true,
            includeItemTypes: ["Movie", "Series"],
            sortBy: "Random",
            sortOrder: "Descending",
            limit: 24,
          });
          if (!cancelled) setHeroFetchedItems(res.items);
        } else if (heroSource === "favorites") {
          const res = await embyApi.getItems({
            recursive: true,
            isFavorite: true,
            includeItemTypes: ["Movie", "Series"],
            sortBy: "DateCreated",
            sortOrder: "Descending",
            limit: 24,
          });
          if (!cancelled) setHeroFetchedItems(res.items);
        }
      } catch {
        if (!cancelled) setHeroFetchedItems([]);
      }
    };

    void fetchHeroPool();
    return () => {
      cancelled = true;
    };
  }, [activeServer, heroSource, refreshTick]);

  // Resolve final deduplicated Hero Carousel items (always Movies/Series with crisp 16:9 backdrop)
  const heroItems = useMemo(() => {
    if (!activeServer || heroSource === "off") return [];
    const latestPool = interleaveLatestSections(latestSections);

    if (heroSource === "latest") {
      return dedupeHeroItems(latestPool);
    }

    if (heroSource === "mixed") {
      const mixedPool: EmbyItem[] = [];
      const maxLen = Math.max(latestPool.length, heroFetchedItems.length);
      for (let i = 0; i < maxLen; i += 1) {
        if (latestPool[i]) mixedPool.push(latestPool[i]);
        if (heroFetchedItems[i]) mixedPool.push(heroFetchedItems[i]);
      }
      return dedupeHeroItems(mixedPool);
    }

    const primary = dedupeHeroItems(heroFetchedItems);
    // Fallback to latest arrivals if e.g. user picked Favorites but has none with backdrop yet
    return primary.length > 0 ? primary : dedupeHeroItems(latestPool);
  }, [activeServer, heroSource, latestSections, heroFetchedItems]);

  // Ambient featured backdrop URL (`01_home.png`: blurred featured poster/backdrop behind dark veil)
  const ambientImageUrl = useMemo(() => {
    if (!activeServer) return undefined;
    const candidate =
      (heroSource !== "off" ? activeHeroItem : null) ??
      resumeItems[0] ??
      latestSections[0]?.items[0] ??
      favoriteItems[0];
    if (!candidate) return undefined;
    return (
      resolveBackdropUrl(activeServer, candidate, 1280) ??
      resolvePosterUrl(activeServer, candidate, 640)
    );
  }, [activeServer, heroSource, activeHeroItem, resumeItems, latestSections, favoriteItems]);

  // Quick lookup from viewId -> latest items so `LibraryEntryCard` always has 4 fallback posters if `previewPosters` is empty
  const latestMapByViewId = useMemo(() => {
    const map = new Map<string, EmbyItem[]>();
    for (const sec of latestSections) {
      map.set(sec.view.id, sec.items);
    }
    return map;
  }, [latestSections]);

  const handleDirectPlay = useCallback(
    async (rawItem: EmbyItem) => {
      if (!activeServer) return;
      try {
        const detail =
          rawItem.mediaSources && rawItem.mediaSources.length > 0
            ? rawItem
            : await embyApi.getItemDetail(rawItem.id);

        const source = detail.mediaSources?.[0];
        if (!source) {
          // If clicked item is a folder/series container without direct source, navigate to detail
          if (detail.type === "Series") {
            pushRoute({ kind: "series-detail", seriesId: detail.id });
          } else {
            pushRoute({ kind: "movie-detail", itemId: detail.id });
          }
          return;
        }

        const savedPref = settings.library.itemPreferences[detail.id];
        const subTitle =
          detail.type === "Episode"
            ? `S${detail.parentIndexNumber ?? 1}E${detail.indexNumber ?? 1} · ${detail.name}`
            : detail.productionYear
              ? String(detail.productionYear)
              : undefined;

        await mpvApi.play({
          itemId: detail.id,
          mediaSourceId: savedPref?.mediaSourceId ?? source.id,
          title:
            detail.type === "Episode" && detail.seriesName ? detail.seriesName : detail.name,
          subTitle,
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
        setMpvError(
          msg || "未检测到可用的 mpv 播放器可执行文件，请在设置中指定 mpv.exe 路径。",
        );
      }
    },
    [activeServer, pushRoute, settings.library.itemPreferences],
  );

  const handleOpenLibraryView = useCallback(
    (view: EmbyLibraryView) => {
      const lowerName = view.name.trim().toLowerCase();
      if (
        view.collectionType === "boxsets" ||
        view.name.trim() === "合集" ||
        lowerName === "collections" ||
        lowerName === "boxsets"
      ) {
        pushRoute({
          kind: "collections",
          parentId: view.id,
          title: view.name,
        });
        return;
      }

      pushRoute({
        kind: "library",
        libraryId: view.id,
        libraryName: view.name,
        collectionType: view.collectionType,
        subTab: "all",
      });
    },
    [pushRoute],
  );

  const libraryStripWheelRef = useHorizontalWheel();
  const homeResumeWheelRef = useHorizontalWheel();

  // 1. Welcome / No-Server Guide
  if (!activeServer) {
    return (
      <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden px-9 pt-16 text-center">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(circle at 35% 30%, rgba(82, 181, 75, 0.12), transparent 55%), radial-gradient(circle at 70% 65%, rgba(92, 72, 138, 0.14), transparent 60%)",
          }}
        />
        <div className="relative z-10 flex flex-col items-center">
          <div className="relative flex items-center justify-center">
            <div
              className="pointer-events-none absolute -inset-4 rounded-full opacity-75 blur-2xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(82, 181, 75, 0.34) 0%, rgba(45, 212, 191, 0.16) 52%, transparent 75%)",
              }}
            />
            <EmbyvAppIcon
              size={72}
              className="relative drop-shadow-[0_14px_32px_rgba(0,0,0,0.62)]"
            />
          </div>
          <h1 className="mt-5 text-[24px] font-bold tracking-tight text-[#F5F7FA]">
            欢迎使用 Embyv
          </h1>
          <p className="mt-2.5 max-w-[440px] text-[13.5px] leading-relaxed text-white/60">
            接入家庭 NAS 或远程 Emby 服务端，浏览高清海报墙、自由切换多版本音轨字幕，并通过
            mpv 内核享受内置自绘暗色 OSD、实时弹幕与 Anime4K 超分硬解播放。
          </p>
          <button
            type="button"
            onClick={() => setAddServerOpen(true)}
            className="mt-7 inline-flex h-[42px] items-center gap-2 rounded-full bg-[#F5F7FA] px-8 text-[14px] font-semibold text-[#0E1318] shadow-lg hover:bg-white transition"
          >
            <Plus className="h-4 w-4 stroke-[2.25]" />
            <span>添加服务器</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden pb-12 pt-[76px]">
      {/* Ambient Blurred Backdrop Layer (`01_home.png`, `02_home_scrolled.png`, `03_favorites_empty.png`) */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        {ambientImageUrl ? (
          <img
            src={ambientImageUrl}
            alt=""
            className="h-full w-full scale-125 object-cover opacity-55 blur-[68px] saturate-[1.35] brightness-[0.48] transition-all duration-700"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background:
                "radial-gradient(circle at 28% 32%, rgba(98, 92, 62, 0.34) 0%, transparent 55%), radial-gradient(circle at 75% 65%, rgba(74, 42, 92, 0.32) 0%, transparent 58%)",
            }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 30% 22%, rgba(11, 17, 24, 0.32) 0%, rgba(11, 17, 24, 0.78) 72%, rgba(11, 17, 24, 0.92) 100%)",
          }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 px-9">
        {topTab === "favorites" ? (
          /* 2A. Top-Bar Favorites View (`03_favorites_empty.png` + populated 7-col grid) */
          loadingFavorites && favoriteItems.length === 0 ? (
            <div className="flex min-h-[420px] items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-white/55" />
            </div>
          ) : favoriteItems.length === 0 ? (
            <EmptyState
              title="暂无数据"
              actionLabel="刷新"
              onAction={() => setRefreshTick((t) => t + 1)}
              className="min-h-[calc(100vh-140px)]"
            />
          ) : (
            <section className="pt-2">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[17px] font-bold text-[#F5F7FA]">我的收藏</h2>
                <span className="text-[12.5px] text-white/60">{favoriteItems.length} 项目</span>
              </div>
              <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
                {favoriteItems.map((item) => (
                  <PosterCard
                    key={item.id}
                    item={item}
                    server={activeServer}
                    onQuickPlay={(it) => void handleDirectPlay(it)}
                    onFavoriteChanged={(target, fav) => {
                      if (!fav) {
                        setFavoriteItems((prev) => prev.filter((p) => p.id !== target.id));
                      }
                    }}
                  />
                ))}
              </div>
            </section>
          )
        ) : (
          /* 2C. Standard Home View (`01_home.png`, `02_home_scrolled.png`) */
          <div className="flex flex-col gap-7">
            {homeError && (
              <div className="flex items-center justify-between rounded-[14px] border border-[#FF5A5F]/30 bg-[#FF5A5F]/12 px-4 py-3 text-xs text-[#FF8084]">
                <span>{homeError}</span>
                <button
                  type="button"
                  onClick={() => setRefreshTick((t) => t + 1)}
                  className="rounded-full bg-white/10 px-3 py-1 text-white hover:bg-white/20 transition"
                >
                  重试
                </button>
              </div>
            )}

            {loadingHome && views.length === 0 && latestSections.length === 0 ? (
              /* Clean Shimmer Skeleton while initial Emby request resolves */
              <div className="space-y-8 pt-1">
                <div>
                  <div className="mb-3 h-5 w-20 animate-pulse rounded bg-white/10" />
                  <div className="flex gap-[18px]">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="space-y-2">
                        <div className="h-[118px] w-[206px] animate-pulse rounded-[12px] bg-white/[0.06]" />
                        <div className="h-3.5 w-20 animate-pulse rounded bg-white/[0.06]" />
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-3 h-5 w-24 animate-pulse rounded bg-white/10" />
                  <div className="grid grid-cols-7 gap-4">
                    {Array.from({ length: 7 }).map((_, idx) => (
                      <div key={idx} className="space-y-2">
                        <div className="aspect-[2/3] w-full animate-pulse rounded-[12px] bg-white/[0.06]" />
                        <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.06]" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Row 0: Full-bleed Immersive Hero Poster Carousel (configurable in Settings → 媒体库) */}
                {heroSource !== "off" && heroItems.length > 0 && (
                  <HomeHeroCarousel
                    items={heroItems}
                    server={activeServer}
                    source={heroSource}
                    onPlay={(item) => void handleDirectPlay(item)}
                    onOpenDetail={(item) => {
                      if (item.type === "Series") {
                        pushRoute({ kind: "series-detail", seriesId: item.id });
                      } else {
                        pushRoute({ kind: "movie-detail", itemId: item.id });
                      }
                    }}
                    onActiveItemChange={setActiveHeroItem}
                  />
                )}

                {/* Row 1: 媒体库 (`01_home.png`: 3+ entry cards with 4-strip collage + reflection) */}
                {!settings.library.hideLibrarySection && views.length > 0 && (
                  <section>
                    <h2 className="mb-3 text-[17px] font-bold tracking-tight text-[#F5F7FA]">
                      媒体库
                    </h2>
                    <div
                      ref={libraryStripWheelRef}
                      className="no-scrollbar flex gap-[18px] overflow-x-auto pb-1"
                    >
                      {views.map((view) => (
                        <LibraryEntryCard
                          key={view.id}
                          view={view}
                          server={activeServer}
                          fallbackItems={latestMapByViewId.get(view.id)}
                          onClick={handleOpenLibraryView}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Row 2: 继续观看 (`01_home.png`: 16:9 236x133px horizontal strip) */}
                {!settings.library.hideContinueWatching && resumeItems.length > 0 && (
                  <section>
                    <h2 className="mb-3 text-[17px] font-bold tracking-tight text-[#F5F7FA]">
                      继续观看
                    </h2>
                    <div
                      ref={homeResumeWheelRef}
                      className="no-scrollbar flex gap-[18px] overflow-x-auto pb-1"
                    >
                      {resumeItems.map((item) => (
                        <ContinueCard
                          key={item.id}
                          item={item}
                          server={activeServer}
                          onPlay={(it) => void handleDirectPlay(it)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Row 3+: Latest per Library (`Movies ›`, `TV shows ›` — 7-column 2:3 Poster Rows) */}
                {latestSections.map(({ view, items }) => (
                  <section key={view.id}>
                    <button
                      type="button"
                      onClick={() => handleOpenLibraryView(view)}
                      className="group mb-3 inline-flex items-center gap-1.5 text-left outline-none"
                    >
                      <span className="text-[17px] font-bold tracking-tight text-[#F5F7FA]">
                        {view.name}
                      </span>
                      <ChevronRight className="h-4 w-4 text-white/65 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-white" />
                    </button>

                    <div className="grid grid-cols-7 gap-4">
                      {items.slice(0, 7).map((item) => (
                        <PosterCard
                          key={item.id}
                          item={item}
                          server={activeServer}
                          onQuickPlay={(it) => void handleDirectPlay(it)}
                        />
                      ))}
                    </div>
                  </section>
                ))}

                {!loadingHome &&
                  views.length === 0 &&
                  resumeItems.length === 0 &&
                  latestSections.length === 0 &&
                  !homeError && (
                    <EmptyState
                      title="暂无媒体库内容"
                      description="当前 Emby 账号下尚未发现可访问的媒体库，请检查服务端媒体库权限或点击刷新。"
                      actionLabel="刷新"
                      onAction={() => setRefreshTick((t) => t + 1)}
                    />
                  )}
              </>
            )}
          </div>
        )}
      </div>

      <MpvLaunchErrorModal errorMessage={mpvError} onClose={() => setMpvError(null)} />
    </div>
  );
};
