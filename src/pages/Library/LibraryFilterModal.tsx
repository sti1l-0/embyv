import React, { useEffect } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/format";

export type PlayedFilterState = "any" | "unplayed" | "played";

export interface LibraryFilterState {
  playedState: PlayedFilterState;
  onlyFavorite: boolean;
  genre: string;
  tag: string;
  year: string;
  studio: string;
  officialRating: string;
}

export const DEFAULT_LIBRARY_FILTERS: LibraryFilterState = {
  playedState: "any",
  onlyFavorite: false,
  genre: "",
  tag: "",
  year: "",
  studio: "",
  officialRating: "",
};

export function hasActiveLibraryFilters(f: LibraryFilterState): boolean {
  return (
    f.playedState !== "any" ||
    f.onlyFavorite ||
    Boolean(f.genre) ||
    Boolean(f.tag) ||
    Boolean(f.year) ||
    Boolean(f.studio) ||
    Boolean(f.officialRating)
  );
}

interface LibraryFilterModalProps {
  open: boolean;
  filters: LibraryFilterState;
  availableGenres: string[];
  availableTags: string[];
  availableYears: number[];
  availableStudios: string[];
  availableRatings: string[];
  onChange: (next: LibraryFilterState) => void;
  onReset: () => void;
  onClose: () => void;
}

/**
 * Centered Filter Panel Modal (`14_movies_filter_panel.png`: width 436px, stadium select rows)
 */
export const LibraryFilterModal: React.FC<LibraryFilterModalProps> = ({
  open,
  filters,
  availableGenres,
  availableTags,
  availableYears,
  availableStudios,
  availableRatings,
  onChange,
  onReset,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const selectCls =
    "h-[38px] w-full appearance-none rounded-full border border-white/[0.12] bg-[#22272E] pl-4 pr-10 text-[13px] text-[#F5F7FA] outline-none transition focus:border-white/[0.45] cursor-pointer";

  const renderSelectField = (
    label: string,
    value: string,
    options: { value: string; label: string }[],
    onSelect: (val: string) => void,
  ) => (
    <div>
      <label className="mb-1.5 block text-[12px] text-white/75">{label}</label>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onSelect(e.target.value)}
          className={selectCls}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-[#181E26] text-[#F5F7FA]">
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
      </div>
    </div>
  );

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] px-4"
    >
      <div className="max-h-[90vh] w-[436px] max-w-full overflow-y-auto rounded-[20px] border border-white/[0.12] bg-[#161B22] px-6 py-5 shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
        {/* Header (`14_movies_filter_panel.png`: "筛选" + circular X) */}
        <div className="flex items-center justify-between">
          <h2 className="text-[18px] font-bold tracking-tight text-[#F5F7FA]">筛选</h2>
          <div className="flex items-center gap-2">
            {hasActiveLibraryFilters(filters) && (
              <button
                type="button"
                onClick={onReset}
                className="rounded-full px-2.5 py-1 text-xs text-white/60 hover:bg-white/[0.08] hover:text-white transition"
              >
                重置
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/75 hover:bg-[#2C333C] hover:text-white transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3.5">
          {/* 1. 播放状态 */}
          {renderSelectField(
            "播放状态",
            filters.playedState,
            [
              { value: "any", label: "任何" },
              { value: "unplayed", label: "未播放" },
              { value: "played", label: "已播放" },
            ],
            (val) => onChange({ ...filters, playedState: val as PlayedFilterState }),
          )}

          {/* 2. 收藏 Checkbox (`14_movies_filter_panel.png`) */}
          <button
            type="button"
            onClick={() => onChange({ ...filters, onlyFavorite: !filters.onlyFavorite })}
            className="mt-0.5 inline-flex w-fit items-center gap-2.5 py-1 text-left text-[13px] text-[#F5F7FA]"
          >
            <span
              className={cn(
                "flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition",
                filters.onlyFavorite
                  ? "border-[#F5F7FA] bg-[#F5F7FA] text-[#0E1318]"
                  : "border-white/25 bg-[#22272E]",
              )}
            >
              {filters.onlyFavorite && <Check className="h-3 w-3 stroke-[2.75]" />}
            </span>
            <span>收藏</span>
          </button>

          {/* 3. 类型 */}
          {renderSelectField(
            "类型",
            filters.genre,
            [
              { value: "", label: "任何" },
              ...availableGenres.map((g) => ({ value: g, label: g })),
            ],
            (val) => onChange({ ...filters, genre: val }),
          )}

          {/* 4. 标签 */}
          {renderSelectField(
            "标签",
            filters.tag,
            [
              { value: "", label: "任何" },
              ...availableTags.map((t) => ({ value: t, label: t })),
            ],
            (val) => onChange({ ...filters, tag: val }),
          )}

          {/* 5. 年份 */}
          {renderSelectField(
            "年份",
            filters.year,
            [
              { value: "", label: "任何" },
              ...availableYears.map((y) => ({ value: String(y), label: String(y) })),
            ],
            (val) => onChange({ ...filters, year: val }),
          )}

          {/* 6. 工作室 */}
          {renderSelectField(
            "工作室",
            filters.studio,
            [
              { value: "", label: "任何" },
              ...availableStudios.map((s) => ({ value: s, label: s })),
            ],
            (val) => onChange({ ...filters, studio: val }),
          )}

          {/* 7. 官方评级 */}
          {renderSelectField(
            "官方评级",
            filters.officialRating,
            [
              { value: "", label: "任何" },
              ...availableRatings.map((r) => ({ value: r, label: r })),
            ],
            (val) => onChange({ ...filters, officialRating: val }),
          )}
        </div>
      </div>
    </div>
  );
};
