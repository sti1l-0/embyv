import React, { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, ListFilter } from "lucide-react";
import { cn } from "@/lib/format";
import type { EmbyCollectionType, EmbySortBy, EmbySortOrder } from "@/types";

export interface SortOptionItem {
  value: EmbySortBy;
  label: string;
  tvLabel?: string;
}

/** 12 Sort Options matching `13_movies_sort_dropdown.png` & `16_tvshows_library_grid.png` */
export const LIBRARY_SORT_OPTIONS: SortOptionItem[] = [
  { value: "DateCreated", label: "加入日期", tvLabel: "更新日期" },
  { value: "SortName", label: "标题" },
  { value: "CommunityRating", label: "IMDb评分" },
  { value: "CriticRating", label: "影评人评分" },
  { value: "ProductionYear", label: "出品年份" },
  { value: "PremiereDate", label: "首映日期" },
  { value: "OfficialRating", label: "官方评级" },
  { value: "DatePlayed", label: "播放日期" },
  { value: "Runtime", label: "播放时长" },
  { value: "Bitrate", label: "比特率" },
  { value: "Size", label: "大小" },
  { value: "Random", label: "随机" },
];

interface LibrarySortDropdownProps {
  collectionType: EmbyCollectionType;
  sortBy: EmbySortBy;
  sortOrder: EmbySortOrder;
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onSelectSort: (nextSortBy: EmbySortBy, nextOrder: EmbySortOrder) => void;
}

export const LibrarySortDropdown: React.FC<LibrarySortDropdownProps> = ({
  collectionType,
  sortBy,
  sortOrder,
  open,
  onToggleOpen,
  onClose,
  onSelectSort,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open, onClose]);

  const getOptionLabel = (opt: SortOptionItem) =>
    collectionType === "tvshows" && opt.tvLabel ? opt.tvLabel : opt.label;

  const currentOpt =
    LIBRARY_SORT_OPTIONS.find((o) => o.value === sortBy) ?? LIBRARY_SORT_OPTIONS[0];

  const handleOptionClick = (optValue: EmbySortBy) => {
    if (optValue === sortBy) {
      onSelectSort(
        optValue,
        sortOrder === "Descending" ? "Ascending" : "Descending",
      );
    } else {
      const defaultOrder: EmbySortOrder =
        optValue === "SortName" ? "Ascending" : "Descending";
      onSelectSort(optValue, defaultOrder);
    }
    onClose();
  };

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger Pill (`08_movies_library_grid.png`: `[ ≡ 加入日期 ↓ ]`) */}
      <button
        type="button"
        onClick={onToggleOpen}
        className="inline-flex h-[36px] items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.04] px-4 text-[13px] font-medium text-[#F5F7FA] hover:border-white/[0.22] hover:bg-white/[0.08] transition"
      >
        <ListFilter className="h-3.5 w-3.5 text-white/75" />
        <span>{getOptionLabel(currentOpt)}</span>
        {sortBy !== "Random" &&
          (sortOrder === "Descending" ? (
            <ArrowDown className="h-3.5 w-3.5 text-white/75" />
          ) : (
            <ArrowUp className="h-3.5 w-3.5 text-white/75" />
          ))}
      </button>

      {/* Frosted Glass Menu (`13_movies_sort_dropdown.png`: 12 items, blur 28px) */}
      {open && (
        <div className="glass-popover absolute left-0 top-[42px] z-45 w-[154px] rounded-[14px] p-1.5">
          {LIBRARY_SORT_OPTIONS.map((opt) => {
            const active = opt.value === sortBy;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleOptionClick(opt.value)}
                className={cn(
                  "flex h-[34px] w-full items-center justify-between rounded-[10px] px-3 text-left text-[13px] transition",
                  active
                    ? "bg-white/[0.12] font-medium text-white"
                    : "text-white/85 hover:bg-white/[0.07] hover:text-white",
                )}
              >
                <span>{getOptionLabel(opt)}</span>
                {active &&
                  opt.value !== "Random" &&
                  (sortOrder === "Descending" ? (
                    <ArrowDown className="h-3.5 w-3.5 text-white/85" />
                  ) : (
                    <ArrowUp className="h-3.5 w-3.5 text-white/85" />
                  ))}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
