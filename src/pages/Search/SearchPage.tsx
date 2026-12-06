import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, History, Loader2, Search as SearchIcon, Trash2, X } from "lucide-react";
import { EmptyState, MpvLaunchErrorModal, PosterCard } from "@/components/media";
import { EmbyBrandIcon } from "@/components/shell/EmbyBrandIcon";
import {
  embyApi,
  mpvApi,
  resolveBackdropUrl,
  resolveLogoUrl,
} from "@/services";
import { cn } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyItem, EmbyItemType } from "@/types";

interface SearchPageProps {
  initialKeyword?: string;
}

const HISTORY_STORAGE_KEY = "emby_mpv_recent_searches_v1";
const MAX_HISTORY_ITEMS = 8;

const TYPE_FILTER_CHIPS: { type: EmbyItemType; label: string }[] = [
  { type: "Movie", label: "电影" },
  { type: "Series", label: "剧" },
  { type: "Episode", label: "集" },
  { type: "Video", label: "视频" },
  { type: "BoxSet", label: "合集" },
  { type: "Person", label: "演职人员" },
];

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    }
    return [];
  } catch {
    return [];
  }
}

function saveSearchHistory(list: string[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Global Search Landing & Results Page (`33_search_landing.png`, `34_search_results.png`):
 * - 555px stadium search input centered in the 64px top bar (`sticky top-[13px] z-50`)
 * - 300ms debounced `embyApi.search`
 * - Recent search suggestion popover (`34`) & quick history chips
 * - Type filter chips (`电影`, `剧`, `集`, `视频`, `合集`, `演职人员`) & server scope chips
 * - 7-col results grid with bottom-left `1080P` & `Mbps` tech badges (`34`)
 */
export const SearchPage: React.FC<SearchPageProps> = ({ initialKeyword = "" }) => {
  const { activeServer, servers, settings, pushRoute, setActiveServerState } = useAppStore();

  const [keyword, setKeyword] = useState(initialKeyword);
  const [debouncedKeyword, setDebouncedKeyword] = useState(initialKeyword.trim());
  const [aggregateSearch, setAggregateSearch] = useState(true);
  const [selectedTypes, setSelectedTypes] = useState<EmbyItemType[]>(["Movie", "Series"]);
  const [selectedServerScope, setSelectedServerScope] = useState<string>("all");

  const [history, setHistory] = useState<string[]>(loadSearchHistory);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [results, setResults] = useState<EmbyItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mpvError, setMpvError] = useState<string | null>(null);

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 300ms debounce on search input
  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedKeyword(keyword.trim());
    }, 300);
    return () => window.clearTimeout(handle);
  }, [keyword]);

  // Close suggestion dropdown when clicking outside
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const recordKeywordToHistory = useCallback((term: string) => {
    const cleaned = term.trim();
    if (!cleaned) return;
    setHistory((prev) => {
      const next = [cleaned, ...prev.filter((item) => item.toLowerCase() !== cleaned.toLowerCase())].slice(
        0,
        MAX_HISTORY_ITEMS,
      );
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const removeHistoryItem = (e: React.MouseEvent, term: string) => {
    e.stopPropagation();
    setHistory((prev) => {
      const next = prev.filter((item) => item !== term);
      saveSearchHistory(next);
      return next;
    });
  };

  const clearAllHistory = () => {
    setHistory([]);
    saveSearchHistory([]);
  };

  // Run live Emby search whenever debouncedKeyword or selectedTypes change
  useEffect(() => {
    if (!activeServer || !debouncedKeyword) {
      setResults([]);
      setTotalCount(0);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;

    const executeSearch = async () => {
      setSearching(true);
      setErrorMsg(null);
      try {
        const res = await embyApi.search({
          keyword: debouncedKeyword,
          includeItemTypes: selectedTypes.length > 0 ? selectedTypes : undefined,
          limit: 56,
        });
        if (!cancelled) {
          setResults(res.items);
          setTotalCount(res.totalRecordCount || res.items.length);
          recordKeywordToHistory(debouncedKeyword);
        }
      } catch (err) {
        if (!cancelled) {
          const msg =
            typeof err === "object" && err !== null && "message" in err
              ? String((err as { message: unknown }).message)
              : String(err);
          setErrorMsg(msg || "搜索请求失败");
          setResults([]);
          setTotalCount(0);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    };

    void executeSearch();
    return () => {
      cancelled = true;
    };
  }, [activeServer, debouncedKeyword, selectedTypes, recordKeywordToHistory]);

  const toggleTypeChip = (t: EmbyItemType) => {
    setSelectedTypes((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t],
    );
  };

  const matchingHistorySuggestions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return history;
    return history.filter((h) => h.toLowerCase().includes(q));
  }, [history, keyword]);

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

  const handleSwitchScopeServer = async (serverId: string) => {
    setSelectedServerScope(serverId);
    if (serverId !== "all" && activeServer?.id !== serverId) {
      try {
        const switched = await embyApi.switchServer(serverId);
        setActiveServerState(switched);
      } catch {
        // Ignore switch failure
      }
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#0B1118] pb-14">
      {/* Centered 555px Stadium Search Capsule inside the 64px Top AppBar (`33_search_landing.png`, `34_search_results.png`) */}
      <div
        ref={searchBoxRef}
        className="sticky top-[13px] z-50 mx-auto w-[555px] max-w-[calc(100vw-240px)]"
      >
        <div className="flex h-[38px] w-full items-center gap-2.5 rounded-full border border-white/[0.24] bg-[#10161E]/95 px-4 shadow-md backdrop-blur-xl transition focus-within:border-white/[0.50]">
          <SearchIcon className="h-4 w-4 shrink-0 text-white/75" />
          <input
            ref={inputRef}
            type="text"
            value={keyword}
            autoFocus
            placeholder="搜索"
            onFocus={() => setDropdownOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && keyword.trim()) {
                setDebouncedKeyword(keyword.trim());
                recordKeywordToHistory(keyword.trim());
                setDropdownOpen(false);
              } else if (e.key === "Escape") {
                setDropdownOpen(false);
              }
            }}
            onChange={(e) => {
              setKeyword(e.target.value);
              setDropdownOpen(true);
            }}
            className="w-full bg-transparent text-[13.5px] text-[#F5F7FA] placeholder:text-white/42 outline-none"
          />
          {searching && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white/60" />}
          {keyword && (
            <button
              type="button"
              title="清空关键词"
              onClick={() => {
                setKeyword("");
                setDebouncedKeyword("");
                inputRef.current?.focus();
              }}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white/65 hover:bg-white/10 hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Instant History Suggestion Popover (`34_search_results.png`: `↺ keyword ×`) */}
        {dropdownOpen && matchingHistorySuggestions.length > 0 && (
          <div className="glass-popover absolute inset-x-0 top-[44px] z-50 rounded-[14px] p-1.5">
            {matchingHistorySuggestions.map((item) => (
              <div
                key={item}
                onClick={() => {
                  setKeyword(item);
                  setDebouncedKeyword(item);
                  setDropdownOpen(false);
                }}
                className="flex h-[36px] cursor-pointer items-center justify-between rounded-[10px] px-3 text-[13px] text-[#F5F7FA] hover:bg-white/[0.10] transition"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <History className="h-3.5 w-3.5 shrink-0 text-white/60" />
                  <span className="truncate">{item}</span>
                </div>
                <button
                  type="button"
                  title="删除记录"
                  onClick={(e) => removeHistoryItem(e, item)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Search Content below AppBar (`y = 74px`) */}
      <div className="mt-[23px] px-9">
        {/* Row 1: Aggregate Toggle + Divider + Type Filter Chips (`33_search_landing.png`) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setAggregateSearch((v) => !v)}
            className={cn(
              "h-[32px] rounded-full border px-4 text-[12.5px] font-medium transition",
              aggregateSearch
                ? "border-white/[0.15] bg-[#3B424C] text-white"
                : "border-white/[0.12] bg-white/[0.03] text-white/80 hover:border-white/25",
            )}
          >
            聚合搜索
          </button>

          <span className="mx-0.5 h-[18px] w-px bg-white/[0.15]" aria-hidden="true" />

          {TYPE_FILTER_CHIPS.map((chip) => {
            const active = selectedTypes.includes(chip.type);
            return (
              <button
                key={chip.type}
                type="button"
                onClick={() => toggleTypeChip(chip.type)}
                className={cn(
                  "h-[32px] rounded-full border px-4 text-[12.5px] font-medium transition",
                  active
                    ? "border-white/[0.15] bg-[#3B424C] text-white"
                    : "border-white/[0.12] bg-white/[0.03] text-white/80 hover:border-white/25 hover:text-white",
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Row 2: Server Scope Chips (`33_search_landing.png`: `[全部] [gzhunas]`) */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSelectedServerScope("all")}
            className={cn(
              "h-[32px] rounded-full border px-5 text-[12.5px] font-medium transition",
              selectedServerScope === "all"
                ? "border-white/[0.15] bg-[#3B424C] text-white"
                : "border-white/[0.12] bg-white/[0.03] text-white/80 hover:border-white/25",
            )}
          >
            全部
          </button>

          {servers.map((srv) => {
            const active = selectedServerScope === srv.id;
            return (
              <button
                key={srv.id}
                type="button"
                onClick={() => void handleSwitchScopeServer(srv.id)}
                className={cn(
                  "h-[32px] rounded-full border px-4 text-[12.5px] font-medium transition",
                  active
                    ? "border-white/[0.15] bg-[#3B424C] text-white"
                    : "border-white/[0.12] bg-white/[0.03] text-white/80 hover:border-white/25",
                )}
              >
                {srv.displayName}
              </button>
            );
          })}
        </div>

        {/* Recent Search Chips on Landing State (when keyword is empty) */}
        {!debouncedKeyword && history.length > 0 && (
          <div className="mt-7">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-white/55">最近搜索</span>
              <button
                type="button"
                onClick={clearAllHistory}
                className="inline-flex items-center gap-1 text-xs text-white/45 hover:text-white/80 transition"
              >
                <Trash2 className="h-3 w-3" />
                <span>清空</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {history.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setKeyword(item);
                    setDebouncedKeyword(item);
                  }}
                  className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.04] px-3.5 text-xs text-white/80 hover:border-white/25 hover:bg-white/[0.08] hover:text-white transition"
                >
                  <History className="h-3 w-3 text-white/50" />
                  <span>{item}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Error Banner */}
        {errorMsg && (
          <div className="mt-5 rounded-[12px] border border-[#FF5A5F]/30 bg-[#FF5A5F]/12 px-4 py-2.5 text-xs text-[#FF8084]">
            {errorMsg}
          </div>
        )}

        {/* Search Results Group (`34_search_results.png`) */}
        {debouncedKeyword && activeServer && (
          <div className="mt-6">
            <div className="mb-4 flex items-center gap-2">
              <EmbyBrandIcon size="sm" />
              <span className="text-[14.5px] font-semibold text-[#F5F7FA]">
                {activeServer.displayName}
              </span>
              <ChevronRight className="h-4 w-4 text-white/60" />
              <span className="ml-1 text-[12.5px] text-white/60">
                {searching ? "正在搜索..." : `已加载 ${results.length} 个结果`}
                {!searching && totalCount > results.length ? `（共 ${totalCount} 个）` : ""}
              </span>
            </div>

            {searching && results.length === 0 ? (
              <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div key={idx} className="space-y-2">
                    <div className="aspect-[2/3] w-full animate-pulse rounded-[12px] bg-white/[0.05]" />
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.05]" />
                  </div>
                ))}
              </div>
            ) : results.length === 0 ? (
              <EmptyState
                title="暂无匹配结果"
                description={`未在 ${activeServer.displayName} 中找到与“${debouncedKeyword}”相关的内容`}
              />
            ) : (
              <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
                {results.map((item) => (
                  <PosterCard
                    key={item.id}
                    item={item}
                    server={activeServer}
                    showTechBadges
                    onQuickPlay={(it) => void handleQuickPlay(it)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {!activeServer && (
          <EmptyState
            title="尚未连接服务器"
            description="请先返回首页添加并登录一台 Emby 媒体服务器后再进行全局搜索"
          />
        )}
      </div>

      <MpvLaunchErrorModal errorMessage={mpvError} onClose={() => setMpvError(null)} />
    </div>
  );
};
