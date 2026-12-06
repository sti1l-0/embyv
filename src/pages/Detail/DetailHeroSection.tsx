import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { cn, formatClockDuration, ticksToSeconds } from "@/lib/format";
import type {
  DetailTitleStyle,
  EmbyMediaSource,
  EmbyMediaStream,
} from "@/types";
import { TrackDropdown, type DropdownOption } from "./TrackDropdown";
import {
  computeResumeProgressPercent,
  formatStreamDropdownLabel,
} from "./detailHelpers";

interface DetailHeroSectionProps {
  title: string;
  backdropUrl?: string;
  logoUrl?: string;
  detailTitleStyle?: DetailTitleStyle;

  /** Metadata line 1 fields */
  communityRating?: number;
  officialRating?: string;
  dateOrYearText?: string;
  seasonCountText?: string;
  runtimeText?: string;
  genres: string[];
  onGenreClick?: (genre: string) => void;

  /** Line 2 tech summary */
  techSummary: string;

  /** Track selectors */
  mediaSources: EmbyMediaSource[];
  selectedMediaSourceId: string;
  onSelectMediaSource: (id: string) => void;

  audioStreams: EmbyMediaStream[];
  selectedAudioIndex: number | null;
  onSelectAudio: (index: number | null) => void;

  subtitleStreams: EmbyMediaStream[];
  selectedSubtitleIndex: number | null;
  onSelectSubtitle: (index: number | null) => void;
  /** Always render subtitle dropdown column on Movie even if empty, or omit when empty on Series */
  alwaysShowSubtitleColumn?: boolean;

  /** Synopsis */
  overview?: string;

  /** Left column secondary actions & Primary CTA */
  played: boolean;
  isFavorite: boolean;
  togglingPlayed?: boolean;
  togglingFavorite?: boolean;
  onTogglePlayed: () => void;
  onToggleFavorite: () => void;
  onRefresh: () => void;

  /** Primary Play / Resume CTA state */
  positionTicks: number;
  runTimeTicks?: number;
  /** Optional episode tag such as `"S2E12"` or `"S1E1"` for Series CTA */
  episodeTag?: string;
  launchingPlayback?: boolean;
  onPlayResume: () => void;
  onPlayFromStart: () => void;
}

/**
 * Shared Movie & Series Hero layout (`17_movie_detail_hero.png`, `22`, `23`, `26_series_detail_hero.png`).
 */
export const DetailHeroSection: React.FC<DetailHeroSectionProps> = ({
  title,
  backdropUrl,
  logoUrl,
  detailTitleStyle = "logoOnly",
  communityRating,
  officialRating,
  dateOrYearText,
  seasonCountText,
  runtimeText,
  genres,
  onGenreClick,
  techSummary,
  mediaSources,
  selectedMediaSourceId,
  onSelectMediaSource,
  audioStreams,
  selectedAudioIndex,
  onSelectAudio,
  subtitleStreams,
  selectedSubtitleIndex,
  onSelectSubtitle,
  alwaysShowSubtitleColumn = false,
  overview,
  played,
  isFavorite,
  togglingPlayed = false,
  togglingFavorite = false,
  onTogglePlayed,
  onToggleFavorite,
  onRefresh,
  positionTicks,
  runTimeTicks,
  episodeTag,
  launchingPlayback = false,
  onPlayResume,
  onPlayFromStart,
}) => {
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBackdropLoaded(false);
  }, [backdropUrl]);

  useEffect(() => {
    setLogoError(false);
  }, [logoUrl]);

  useEffect(() => {
    setOverviewExpanded(false);
  }, [overview]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [moreMenuOpen]);

  const hasResume = positionTicks > 0;
  const resumeClock = formatClockDuration(ticksToSeconds(positionTicks));
  const resumePercent = computeResumeProgressPercent(positionTicks, runTimeTicks);

  // Version options
  const versionOptions: DropdownOption<string>[] =
    mediaSources.length > 0
      ? mediaSources.map((ms) => ({
          value: ms.id,
          label: ms.name || title,
        }))
      : [{ value: selectedMediaSourceId || "default", label: title }];

  // Audio options (`关闭` + streams)
  const audioOptions: DropdownOption<number | null>[] = [
    { value: null, label: "关闭" },
    ...audioStreams.map((stream) => ({
      value: stream.index,
      label: formatStreamDropdownLabel(stream),
    })),
  ];

  // Subtitle options (`关闭` + streams)
  const subtitleOptions: DropdownOption<number | null>[] = [
    { value: null, label: "关闭" },
    ...subtitleStreams.map((stream) => ({
      value: stream.index,
      label: formatStreamDropdownLabel(stream),
    })),
  ];

  const showAudioSelector = alwaysShowSubtitleColumn || audioStreams.length > 0;
  const showSubtitleSelector = alwaysShowSubtitleColumn || subtitleStreams.length > 0;

  const canShowLogo = Boolean(logoUrl) && !logoError && detailTitleStyle !== "textOnly";
  const showOverviewToggle = Boolean(overview && overview.length > 130);

  return (
    <section className="relative w-full">
      {/* Full-bleed Hero Backdrop Layer extending to top of viewport */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[590px] overflow-hidden select-none">
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt=""
            onLoad={() => setBackdropLoaded(true)}
            className={cn(
              "h-full w-full object-cover object-top transition-opacity duration-300",
              backdropLoaded ? "opacity-100" : "opacity-0",
            )}
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#1A2330] via-[#121923] to-[#0B1118]" />
        )}

        {/* Dual-layer left & bottom dark gradient masks into #0B1118 (`DESIGN_SPEC_MVP.md` §2.5.A) */}
        <div
          className="absolute inset-0"
          style={{
            background: `
              linear-gradient(
                to bottom,
                rgba(11, 17, 24, 0.20) 0%,
                rgba(11, 17, 24, 0.14) 38%,
                rgba(11, 17, 24, 0.70) 72%,
                #0B1118 100%
              ),
              linear-gradient(
                to right,
                rgba(11, 17, 24, 0.84) 0%,
                rgba(11, 17, 24, 0.54) 34%,
                rgba(11, 17, 24, 0.18) 68%,
                rgba(11, 17, 24, 0.32) 100%
              )
            `,
          }}
        />
      </div>

      {/* Two-Column Hero Content (`pt-20` clearance + tall hero frame matching `17` & `26`) */}
      <div className="relative z-10 grid grid-cols-[224px_minmax(0,1fr)] items-end gap-[36px] px-[44px] pt-[186px]">
        {/* Left Column (`224px` fixed) */}
        <div className="flex w-[224px] flex-col gap-[12px]">
          {/* ClearLogo or Styled Text Fallback */}
          <div className="mb-1 flex min-h-[72px] flex-col justify-end">
            {canShowLogo ? (
              <>
                <img
                  src={logoUrl}
                  alt={title}
                  onError={() => setLogoError(true)}
                  className="max-h-[124px] w-auto max-w-[224px] object-contain object-left-bottom drop-shadow-[0_4px_16px_rgba(0,0,0,0.65)]"
                />
                {detailTitleStyle === "logoAndText" && (
                  <h1 className="mt-2 line-clamp-1 text-[16px] font-bold text-[#F5F7FA]/90 drop-shadow">
                    {title}
                  </h1>
                )}
              </>
            ) : (
              <h1
                title={title}
                className="line-clamp-2 text-[28px] font-extrabold leading-[1.2] text-white [text-shadow:0_2px_14px_rgba(0,0,0,0.72)]"
              >
                {title}
              </h1>
            )}
          </div>

          {/* 3 Equal-Width Secondary Stadium Pills (`68×34px`, `gap: 10px`, total `224px`) */}
          <div className="grid w-[224px] grid-cols-3 gap-[10px]">
            {/* 1. Played Toggle (`⊙✓`) */}
            <button
              type="button"
              disabled={togglingPlayed}
              onClick={onTogglePlayed}
              title={played ? "标记为未观看" : "标记为已观看"}
              className={cn(
                "grid h-[34px] w-[68px] place-items-center rounded-full border backdrop-blur-md transition",
                played
                  ? "border-white/[0.28] bg-white/[0.18] text-white"
                  : "border-white/[0.12] bg-[#141920]/68 text-white/80 hover:border-white/[0.22] hover:bg-[#1C222B]/80 hover:text-white",
              )}
            >
              <span
                className={cn(
                  "flex h-[17px] w-[17px] items-center justify-center rounded-full border transition",
                  played
                    ? "border-white bg-white text-[#0E1318]"
                    : "border-current bg-transparent",
                )}
              >
                <Check className="h-[10.5px] w-[10.5px]" strokeWidth={2.6} />
              </span>
            </button>

            {/* 2. Favorite Toggle (`♡`) */}
            <button
              type="button"
              disabled={togglingFavorite}
              onClick={onToggleFavorite}
              title={isFavorite ? "取消收藏" : "加入收藏"}
              className={cn(
                "grid h-[34px] w-[68px] place-items-center rounded-full border backdrop-blur-md transition",
                isFavorite
                  ? "border-white/[0.24] bg-white/[0.14] text-[#FF5A5F]"
                  : "border-white/[0.12] bg-[#141920]/68 text-white/80 hover:border-white/[0.22] hover:bg-[#1C222B]/80 hover:text-white",
              )}
            >
              <Heart
                className={cn("h-[16px] w-[16px]", isFavorite && "fill-[#FF5A5F] text-[#FF5A5F]")}
                strokeWidth={1.9}
              />
            </button>

            {/* 3. More Menu (`⋯`) */}
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                title="更多操作"
                className={cn(
                  "grid h-[34px] w-[68px] place-items-center rounded-full border backdrop-blur-md transition",
                  moreMenuOpen
                    ? "border-white/[0.28] bg-[#1C222B]/85 text-white"
                    : "border-white/[0.12] bg-[#141920]/68 text-white/80 hover:border-white/[0.22] hover:bg-[#1C222B]/80 hover:text-white",
                )}
              >
                <MoreHorizontal className="h-[17px] w-[17px]" />
              </button>

              {moreMenuOpen && (
                <div className="absolute left-0 top-full z-50 mt-[6px] w-[152px] rounded-[14px] border border-white/[0.12] bg-[#1A1F26]/92 p-[6px] shadow-[0_12px_32px_rgba(0,0,0,0.52)] backdrop-blur-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onPlayFromStart();
                    }}
                    className="flex h-[34px] w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[12.5px] text-[#F5F7FA] transition hover:bg-white/[0.10]"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-white/75" />
                    <span>从头播放</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onRefresh();
                    }}
                    className="flex h-[34px] w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[12.5px] text-[#F5F7FA] transition hover:bg-white/[0.10]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-white/75" />
                    <span>刷新</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Primary Play / Resume Capsule (`224×42px`) */}
          <button
            type="button"
            disabled={launchingPlayback}
            onClick={onPlayResume}
            className={cn(
              "group relative flex h-[42px] w-[224px] items-center justify-center overflow-hidden rounded-full transition active:scale-[0.99] disabled:opacity-65",
              hasResume
                ? "bg-[#C2C7CE] hover:brightness-105"
                : "bg-[#F5F7FA] hover:bg-white",
            )}
          >
            {hasResume && (
              <span
                className="pointer-events-none absolute inset-y-0 left-0 bg-white transition-all duration-300"
                style={{ width: `${resumePercent}%` }}
              />
            )}

            <span className="relative z-10 inline-flex items-center gap-2 px-3 text-[13.5px] font-semibold text-[#0E1318] [font-variant-numeric:tabular-nums]">
              {launchingPlayback ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#0E1318]" />
                  <span>正在启动…</span>
                </>
              ) : hasResume ? (
                <>
                  {/* `|▶` Resume Icon (`26_series_detail_hero.png`) */}
                  <svg
                    viewBox="0 0 16 14"
                    className="h-[13px] w-[14px] shrink-0 fill-[#0E1318]"
                    aria-hidden="true"
                  >
                    <rect x="1" y="1.5" width="2" height="11" rx="0.8" />
                    <path d="M5.2 1.8c0-.6.65-.98 1.17-.67l7.6 4.7c.5.31.5 1.03 0 1.34l-7.6 4.7c-.52.31-1.17-.06-1.17-.67V1.8z" />
                  </svg>
                  <span className="truncate">
                    {episodeTag
                      ? `继续播放 ${episodeTag} ${resumeClock}`
                      : `继续播放 ${resumeClock}`}
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-[14px] w-[14px] shrink-0 fill-[#0E1318] text-[#0E1318]" />
                  <span className="truncate">
                    {episodeTag ? `播放 ${episodeTag}` : "播放"}
                  </span>
                </>
              )}
            </span>
          </button>
        </div>

        {/* Right Metadata & Track Selector Column */}
        <div className="flex min-w-0 flex-col justify-end">
          {/* Line 1: Rating + OfficialRating + Date/Year + Seasons + Runtime + Genres */}
          <div className="flex flex-wrap items-center gap-x-[12px] gap-y-1.5 text-[13px] text-[#F5F7FA]">
            {typeof communityRating === "number" && communityRating > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#FFC53D] [font-variant-numeric:tabular-nums]">
                <span>★</span>
                <span>{communityRating.toFixed(1)}</span>
              </span>
            )}

            {officialRating && (
              <span className="text-[#F5F7FA]/95">{officialRating}</span>
            )}

            {dateOrYearText && (
              <span className="text-[#F5F7FA]/95 [font-variant-numeric:tabular-nums]">
                {dateOrYearText}
              </span>
            )}

            {seasonCountText && (
              <span className="text-[#F5F7FA]/95">{seasonCountText}</span>
            )}

            {runtimeText && runtimeText !== "—" && (
              <span className="text-[#F5F7FA]/95 [font-variant-numeric:tabular-nums]">
                {runtimeText}
              </span>
            )}

            {genres.length > 0 && (
              <div className="inline-flex flex-wrap items-center gap-x-[10px] gap-y-1">
                {genres.map((genre) =>
                  onGenreClick ? (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => onGenreClick(genre)}
                      className="text-[#F5F7FA]/95 transition hover:text-white hover:underline underline-offset-4"
                    >
                      {genre}
                    </button>
                  ) : (
                    <span key={genre} className="text-[#F5F7FA]/95">
                      {genre}
                    </span>
                  ),
                )}
              </div>
            )}
          </div>

          {/* Line 2: Technical Stream Summary (`1080p HEVC · 3.8 GB · 3.7 Mbps · MKV`) */}
          {techSummary && (
            <div className="mt-[6px] text-[12px] text-white/[0.82] [font-variant-numeric:tabular-nums]">
              {techSummary}
            </div>
          )}

          {/* Line 3: Version / Audio / Subtitle Selector Row */}
          <div className="mt-[10px] grid max-w-[736px] grid-cols-3 gap-[14px]">
            <TrackDropdown<string>
              label="版本:"
              value={selectedMediaSourceId}
              options={versionOptions}
              onChange={onSelectMediaSource}
              staticWhenSingle={true}
              showCheckmark={true}
            />

            {showAudioSelector && (
              <TrackDropdown<number | null>
                label="音频:"
                value={selectedAudioIndex}
                options={audioOptions}
                onChange={onSelectAudio}
                showCheckmark={true}
              />
            )}

            {showSubtitleSelector && (
              <TrackDropdown<number | null>
                label="字幕:"
                value={selectedSubtitleIndex}
                options={subtitleOptions}
                onChange={onSelectSubtitle}
                showCheckmark={true}
              />
            )}
          </div>

          {/* Line 4: Synopsis (`line-clamp-3` + Expand Toggle) */}
          {overview && (
            <div className="mt-[14px] max-w-[920px]">
              <p
                onClick={() => {
                  if (showOverviewToggle) setOverviewExpanded((prev) => !prev);
                }}
                className={cn(
                  "text-[13px] leading-[1.65] text-white/[0.88]",
                  !overviewExpanded && "line-clamp-3",
                  showOverviewToggle && "cursor-pointer",
                )}
              >
                {overview}
              </p>
              {showOverviewToggle && (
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
      </div>
    </section>
  );
};
