import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/format";

export interface DropdownOption<T extends string | number | null> {
  value: T;
  label: string;
}

interface TrackDropdownProps<T extends string | number | null> {
  label?: string;
  value: T;
  options: DropdownOption<T>[];
  onChange: (next: T) => void;
  /** When true (e.g. single MediaSource version), renders a static non-chevron pill (`17_movie_detail_hero.png`) */
  staticWhenSingle?: boolean;
  showCheckmark?: boolean;
  minWidthClass?: string;
  className?: string;
}

/**
 * Custom dark glassmorphic capsule dropdown matching `22_movie_detail_audio_dropdown.png`,
 * `23_movie_detail_subtitle_dropdown.png`, and `27_series_season_dropdown.png`.
 */
export function TrackDropdown<T extends string | number | null>({
  label,
  value,
  options,
  onChange,
  staticWhenSingle = false,
  showCheckmark = true,
  minWidthClass,
  className,
}: TrackDropdownProps<T>): React.ReactElement {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isStatic = staticWhenSingle && options.length <= 1;
  const activeOption = options.find((opt) => opt.value === value);
  const displayLabel = activeOption?.label ?? (options[0]?.label ?? "—");

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={cn("relative min-w-0", minWidthClass, className)}>
      {label && (
        <div className="mb-1 text-[11.5px] font-medium leading-[1.3] text-white/[0.68]">
          {label}
        </div>
      )}

      {isStatic ? (
        <div
          title={displayLabel}
          className="flex h-[36px] w-full items-center rounded-full border border-white/[0.12] bg-[#141920]/72 px-[14px] text-[12.5px] font-normal text-[#F5F7FA] backdrop-blur-md"
        >
          <span className="truncate">{displayLabel}</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          title={displayLabel}
          className={cn(
            "flex h-[36px] w-full items-center justify-between gap-2 rounded-full border bg-[#141920]/72 px-[14px] text-left text-[12.5px] font-normal text-[#F5F7FA] backdrop-blur-md transition",
            open
              ? "border-white/[0.28] bg-[#1C222B]/85"
              : "border-white/[0.12] hover:border-white/[0.22] hover:bg-[#1C222B]/78",
          )}
        >
          <span className="min-w-0 flex-1 truncate">{displayLabel}</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-white/70 transition-transform duration-150",
              open && "rotate-180",
            )}
          />
        </button>
      )}

      {open && !isStatic && (
        <div
          role="listbox"
          className="absolute left-0 top-full z-50 mt-[6px] max-h-[264px] min-w-full w-max max-w-[340px] overflow-y-auto rounded-[14px] border border-white/[0.12] bg-[#1A1F26]/90 p-[6px] shadow-[0_12px_32px_rgba(0,0,0,0.48),0_2px_8px_rgba(0,0,0,0.28)] backdrop-blur-2xl"
        >
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            return (
              <button
                key={`${String(opt.value)}_${idx}`}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex min-h-[34px] w-full items-center justify-between gap-3 rounded-[10px] px-[12px] py-1.5 text-left text-[12.5px] transition",
                  selected
                    ? "bg-white/[0.12] font-medium text-[#F5F7FA]"
                    : "text-white/[0.82] hover:bg-white/[0.06] hover:text-[#F5F7FA]",
                )}
              >
                <span className="truncate">{opt.label}</span>
                {showCheckmark && selected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#F5F7FA]" strokeWidth={2.25} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
