import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  Heart,
  MoreHorizontal,
  RefreshCw,
  User,
} from "lucide-react";
import { EmptyState, PosterCard } from "@/components/media";
import { onBrowseRefresh } from "@/components/shell/browseBridge";
import { cn } from "@/lib/format";
import { embyApi, resolvePosterUrl } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyExternalUrl, EmbyItem } from "@/types";

export interface PersonDetailPageProps {
  personId: string;
  personName?: string;
}

function formatPersonDateLine(person: EmbyItem | null): string {
  if (!person) return "";
  const formatIso = (iso?: string): string => {
    if (!iso) return "";
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate(),
      ).padStart(2, "0")}`;
    }
    return "";
  };

  const birth = formatIso(person.premiereDate);
  const death = formatIso(person.endDate);
  if (birth && death) return `${birth} — ${death}`;
  if (birth) return birth;
  return "";
}

function buildPersonExternalLinks(person: EmbyItem | null): EmbyExternalUrl[] {
  if (!person) return [];
  const result: EmbyExternalUrl[] = [];
  const seenNames = new Set<string>();
  const seenUrls = new Set<string>();

  const pushLink = (name: string, url: string) => {
    const cleanUrl = url.trim();
    const cleanName = name.trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return;
    if (seenUrls.has(cleanUrl) || seenNames.has(cleanName.toLowerCase())) return;
    seenUrls.add(cleanUrl);
    seenNames.add(cleanName.toLowerCase());
    result.push({ name: cleanName, url: cleanUrl });
  };

  for (const ext of person.externalUrls ?? []) {
    pushLink(ext.name, ext.url);
  }

  const providers = person.providerIds ?? {};
  const findProvider = (key: string): string | undefined => {
    const k = Object.keys(providers).find((p) => p.toLowerCase() === key.toLowerCase());
    return k ? providers[k] : undefined;
  };

  const imdb = findProvider("Imdb");
  if (imdb) {
    pushLink("IMDb", `https://www.imdb.com/name/${encodeURIComponent(imdb)}/`);
  }

  const tmdb = findProvider("Tmdb");
  if (tmdb) {
    pushLink("TheMovieDb", `https://www.themoviedb.org/person/${encodeURIComponent(tmdb)}`);
  }

  return result;
}

async function openExternalUrlSafe(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  try {
    await openUrl(url);
  } catch {
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }
}

/**
 * Person / Actor Detail View (`24_person_detail.png`, `25_person_detail_scrolled.png`)
 * Iteration 2 Wave 2 owner: `ui-detail` (`src/pages/Person/**`).
 */
export const PersonDetailPage: React.FC<PersonDetailPageProps> = ({
  personId,
  personName,
}) => {
  const { activeServer } = useAppStore();

  const [person, setPerson] = useState<EmbyItem | null>(null);
  const [credits, setCredits] = useState<EmbyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [portraitLoaded, setPortraitLoaded] = useState(false);
  const [portraitError, setPortraitError] = useState(false);
  const [togglingFav, setTogglingFav] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [copiedName, setCopiedName] = useState(false);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [moviesExpanded, setMoviesExpanded] = useState(false);
  const [seriesExpanded, setSeriesExpanded] = useState(false);

  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const fetchPersonData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const [detailRes, itemsRes] = await Promise.all([
          embyApi.getItemDetail(personId),
          embyApi
            .getPersonItems(personId, ["Movie", "Series"], 120)
            .catch(() => ({ items: [] as EmbyItem[], totalRecordCount: 0, startIndex: 0 })),
        ]);
        setPerson(detailRes);
        setCredits(itemsRes.items ?? []);
      } catch (err) {
        if (!silent) {
          const msg =
            err && typeof err === "object" && "message" in err
              ? String((err as { message: unknown }).message)
              : "无法获取演职人员信息";
          setLoadError(msg);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [personId],
  );

  useEffect(() => {
    setPortraitLoaded(false);
    setPortraitError(false);
    setBioExpanded(false);
    setMoviesExpanded(false);
    setSeriesExpanded(false);
    void fetchPersonData();
  }, [fetchPersonData]);

  useEffect(() => {
    return onBrowseRefresh(() => {
      void fetchPersonData(true);
    });
  }, [fetchPersonData]);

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

  const movieCredits = useMemo(
    () => credits.filter((it) => it.type === "Movie" || it.type === "Video"),
    [credits],
  );

  const seriesCredits = useMemo(
    () => credits.filter((it) => it.type === "Series"),
    [credits],
  );

  const externalLinks = useMemo(() => buildPersonExternalLinks(person), [person]);

  const handleToggleFavorite = async () => {
    if (!person || togglingFav) return;
    const prev = person.userData;
    const nextFav = !prev.isFavorite;
    setTogglingFav(true);
    setPerson((cur) =>
      cur ? { ...cur, userData: { ...cur.userData, isFavorite: nextFav } } : cur,
    );
    try {
      const updated = await embyApi.toggleFavorite(person.id, nextFav);
      setPerson((cur) => (cur ? { ...cur, userData: updated } : cur));
    } catch {
      setPerson((cur) => (cur ? { ...cur, userData: prev } : cur));
    } finally {
      setTogglingFav(false);
    }
  };

  const handleCopyName = async () => {
    const text = person?.name ?? personName ?? "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedName(true);
      window.setTimeout(() => setCopiedName(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
    setMoreOpen(false);
  };

  if (loading) {
    return (
      <div className="min-h-full w-full bg-[#0B1118] px-9 pt-[76px] pb-14 text-[#F5F7FA]">
        <div className="grid grid-cols-[232px_minmax(0,1fr)] items-start gap-9">
          <div className="h-[348px] w-[232px] animate-pulse rounded-[16px] bg-white/[0.05]" />
          <div className="space-y-4 pt-1">
            <div className="h-8 w-44 animate-pulse rounded-lg bg-white/[0.07]" />
            <div className="flex gap-2.5">
              <div className="h-9 w-9 animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-9 w-9 animate-pulse rounded-full bg-white/[0.06]" />
            </div>
            <div className="h-20 max-w-[640px] animate-pulse rounded-xl bg-white/[0.04]" />
          </div>
        </div>

        <div className="mt-9">
          <div className="mb-3 h-5 w-24 animate-pulse rounded bg-white/[0.06]" />
          <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="aspect-[2/3] w-full animate-pulse rounded-[12px] bg-white/[0.05]"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError && !person) {
    return (
      <div className="flex min-h-[75vh] flex-col items-center justify-center bg-[#0B1118] px-8 pt-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FF5A5F]/15 text-[#FF5A5F]">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-[18px] font-bold text-[#F5F7FA]">无法加载演职人员信息</h2>
        <p className="mt-2 max-w-md text-[13px] text-white/60">{loadError}</p>
        <button
          type="button"
          onClick={() => void fetchPersonData()}
          className="mt-5 inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.08] px-[26px] text-[13px] font-medium text-[#F5F7FA] transition hover:bg-white/[0.14]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重试
        </button>
      </div>
    );
  }

  const displayName = person?.name ?? personName ?? "演职人员";
  const portraitUrl =
    person && !portraitError ? resolvePosterUrl(activeServer, person, 520) : undefined;
  const dateLine = formatPersonDateLine(person);
  const isFavorite = Boolean(person?.userData?.isFavorite);
  const overview = person?.overview?.trim() ?? "";
  const canToggleBio = overview.length > 180;

  const visibleMovies = moviesExpanded ? movieCredits : movieCredits.slice(0, 7);
  const visibleSeries = seriesExpanded ? seriesCredits : seriesCredits.slice(0, 7);

  return (
    <div className="min-h-full w-full bg-[#0B1118] px-9 pt-[76px] pb-14 text-[#F5F7FA]">
      {/* Hero Split (`24_person_detail.png`: 232×348 portrait + right metadata & two 36×36 circles) */}
      <section className="grid grid-cols-[232px_minmax(0,1fr)] items-start gap-9">
        {/* Left 2:3 Portrait (`232 × 348 px`, `rounded-[16px]`) */}
        <div className="relative h-[348px] w-[232px] overflow-hidden rounded-[16px] border border-white/[0.08] bg-[#161C24] shadow-[0_12px_32px_rgba(0,0,0,0.38)]">
          {portraitUrl ? (
            <>
              {!portraitLoaded && (
                <div className="absolute inset-0 animate-pulse bg-[#1B222C]" />
              )}
              <img
                src={portraitUrl}
                alt={displayName}
                onLoad={() => setPortraitLoaded(true)}
                onError={() => setPortraitError(true)}
                className={cn(
                  "h-full w-full object-cover transition-opacity duration-200",
                  portraitLoaded ? "opacity-100" : "opacity-0",
                )}
              />
            </>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#161C24] text-white/[0.32]">
              <User className="h-[56px] w-[56px]" strokeWidth={1.4} />
            </div>
          )}
        </div>

        {/* Right Actor Info Column */}
        <div className="min-w-0 pt-1">
          <h1 className="text-[28px] font-bold leading-[1.25] tracking-[-0.01em] text-[#F5F7FA]">
            {displayName}
          </h1>

          {dateLine && (
            <div className="mt-2 text-[13px] text-white/[0.62] [font-variant-numeric:tabular-nums]">
              {dateLine}
            </div>
          )}

          {/* Two True `36×36px` Circular Action Buttons (`24_person_detail.png`) */}
          <div className="mt-[14px] flex items-center gap-[10px]">
            <button
              type="button"
              disabled={!person || togglingFav}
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
                <div className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[152px] rounded-[14px] p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      void fetchPersonData();
                    }}
                    className="flex h-[34px] w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[12.5px] text-[#F5F7FA] transition hover:bg-white/[0.10]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-white/75" />
                    <span>刷新</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyName()}
                    className="flex h-[34px] w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[12.5px] text-[#F5F7FA] transition hover:bg-white/[0.10]"
                  >
                    {copiedName ? (
                      <Check className="h-3.5 w-3.5 text-[#52B54B]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-white/75" />
                    )}
                    <span>{copiedName ? "已复制" : "复制姓名"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Expandable Biography (`Overview`) */}
          {overview && (
            <div className="mt-4 max-w-[760px]">
              <p
                onClick={() => {
                  if (canToggleBio) setBioExpanded((prev) => !prev);
                }}
                className={cn(
                  "text-[13px] leading-[1.65] text-white/[0.82]",
                  !bioExpanded && "line-clamp-4",
                  canToggleBio && "cursor-pointer",
                )}
              >
                {overview}
              </p>

              {canToggleBio && (
                <button
                  type="button"
                  onClick={() => setBioExpanded((prev) => !prev)}
                  className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium text-white/60 transition hover:text-white"
                >
                  {bioExpanded ? (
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

      {/* Filmography Sections (`电影 ›`, `剧集 ›`) */}
      <div className="mt-8 flex flex-col gap-7">
        {movieCredits.length === 0 && seriesCredits.length === 0 ? (
          <EmptyState
            title="暂无参演作品"
            actionLabel="刷新"
            onAction={() => void fetchPersonData()}
            className="min-h-[240px] py-10"
          />
        ) : (
          <>
            {movieCredits.length > 0 && (
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      if (movieCredits.length > 7) {
                        setMoviesExpanded((prev) => !prev);
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 text-[17px] font-bold text-[#F5F7FA]",
                      movieCredits.length > 7
                        ? "cursor-pointer hover:text-white"
                        : "cursor-default",
                    )}
                  >
                    <span>电影</span>
                    <ChevronRight
                      className={cn(
                        "h-4 w-4 text-white/65 transition-transform duration-150",
                        moviesExpanded && "rotate-90",
                      )}
                    />
                  </button>

                  {movieCredits.length > 7 && (
                    <button
                      type="button"
                      onClick={() => setMoviesExpanded((prev) => !prev)}
                      className="text-[12px] text-white/60 transition hover:text-white"
                    >
                      {moviesExpanded
                        ? "收起"
                        : `展开全部 ${movieCredits.length} 部`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
                  {visibleMovies.map((item) => (
                    <PosterCard key={item.id} item={item} server={activeServer} />
                  ))}
                </div>
              </section>
            )}

            {seriesCredits.length > 0 && (
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      if (seriesCredits.length > 7) {
                        setSeriesExpanded((prev) => !prev);
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 text-[17px] font-bold text-[#F5F7FA]",
                      seriesCredits.length > 7
                        ? "cursor-pointer hover:text-white"
                        : "cursor-default",
                    )}
                  >
                    <span>剧集</span>
                    <ChevronRight
                      className={cn(
                        "h-4 w-4 text-white/65 transition-transform duration-150",
                        seriesExpanded && "rotate-90",
                      )}
                    />
                  </button>

                  {seriesCredits.length > 7 && (
                    <button
                      type="button"
                      onClick={() => setSeriesExpanded((prev) => !prev)}
                      className="text-[12px] text-white/60 transition hover:text-white"
                    >
                      {seriesExpanded
                        ? "收起"
                        : `展开全部 ${seriesCredits.length} 部`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-7 gap-x-4 gap-y-[26px]">
                  {visibleSeries.map((item) => (
                    <PosterCard key={item.id} item={item} server={activeServer} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {/* External Links (`25_person_detail_scrolled.png`: 36px IMDb / TheMovieDb capsules) */}
      {externalLinks.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[17px] font-bold text-[#F5F7FA]">外部链接</h2>
          <div className="flex flex-wrap gap-2.5">
            {externalLinks.map((ext) => (
              <button
                key={`${ext.name}_${ext.url}`}
                type="button"
                title={ext.url}
                onClick={() => void openExternalUrlSafe(ext.url)}
                className="inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.04] px-5 text-[13px] font-medium text-[#F5F7FA] transition hover:border-white/[0.22] hover:bg-white/[0.09]"
              >
                <ExternalLink className="h-[14px] w-[14px] text-white/75" />
                <span>{ext.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
