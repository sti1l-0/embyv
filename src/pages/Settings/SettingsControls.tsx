import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/format";

/**
 * Settings Group Card (`#141920`, `16px` radius, `1px` subtle border).
 * Avoids `overflow-hidden` so floating capsule dropdown menus never clip.
 */
export const SettingsCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div
    className={cn(
      "mb-4 divide-y divide-white/[0.08] rounded-[16px] border border-white/[0.08] bg-[#141920]",
      className,
    )}
  >
    {children}
  </div>
);

interface SettingsRowProps {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export const SettingsRow: React.FC<SettingsRowProps> = ({
  icon,
  title,
  description,
  children,
  onClick,
  className,
}) => (
  <div
    onClick={onClick}
    className={cn(
      "flex min-h-[76px] items-center justify-between gap-6 px-[22px] py-4",
      onClick && "cursor-pointer hover:bg-white/[0.02] transition",
      className,
    )}
  >
    <div className="flex min-w-0 items-center gap-3.5">
      {icon && <div className="shrink-0 text-white/75">{icon}</div>}
      <div className="min-w-0">
        <div className="text-[14px] font-medium text-[#F5F7FA]">{title}</div>
        {description && (
          <div className="mt-0.5 text-[12px] leading-[1.45] text-white/60 break-all">
            {description}
          </div>
        )}
      </div>
    </div>
    {children && <div className="shrink-0">{children}</div>}
  </div>
);

/**
 * Monochrome Inverted Toggle Switch (`39`, `48`, `52`)
 * OFF: `#282F38` track + `#F5F7FA` thumb
 * ON:  `#F5F7FA` track + `#141920` dark charcoal thumb
 */
export const MonochromeSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}> = ({ checked, onChange, disabled = false, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      if (!disabled) onChange(!checked);
    }}
    className={cn(
      "relative inline-flex h-[24px] w-[42px] shrink-0 cursor-pointer items-center rounded-full border p-[3px] transition-colors duration-150",
      checked
        ? "border-[#F5F7FA] bg-[#F5F7FA]"
        : "border-white/[0.14] bg-[#282F38]",
      disabled && "cursor-not-allowed opacity-45",
    )}
  >
    <span
      className={cn(
        "block h-[16px] w-[16px] rounded-full transition-transform duration-150",
        checked
          ? "translate-x-[18px] bg-[#141920]"
          : "translate-x-0 bg-[#F5F7FA]",
      )}
    />
  </button>
);

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Custom Frosted-Glass Capsule Select (`39`, `47`, `48`, `00_设计稿说明.md` §6.4)
 */
export function CapsuleSelect<T extends string>({
  value,
  options,
  onChange,
  widthClass = "w-[192px]",
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (next: T) => void;
  widthClass?: string;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const currentLabel =
    options.find((opt) => opt.value === value)?.label ?? String(value);

  return (
    <div ref={rootRef} className={cn("relative", widthClass)}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="flex h-[36px] w-full items-center justify-between gap-2 rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] font-medium text-[#F5F7FA] hover:border-white/[0.22] hover:bg-[#2A313B] transition"
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-white/65 transition-transform duration-150",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-[42px] z-50 max-h-[260px] min-w-full overflow-y-auto rounded-[14px] border border-white/[0.12] bg-[#1A1F26]/95 p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.52),0_2px_8px_rgba(0,0,0,0.3)] backdrop-blur-2xl">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex h-[34px] w-full items-center justify-between gap-3 whitespace-nowrap rounded-[10px] px-3 text-left text-[13px] transition",
                  active
                    ? "bg-white/[0.12] font-medium text-white"
                    : "text-white/82 hover:bg-white/[0.06] hover:text-white",
                )}
              >
                <span>{opt.label}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Monochrome Range Slider (`47_settings_interaction.png`, `51_settings_subtitle_style.png`, `52`)
 * `[Track: 156px × 4px] + [Value Text: right-aligned tabular-nums]`
 */
export const SettingsSlider: React.FC<{
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (val: number) => string;
  onChange: (next: number) => void;
}> = ({ value, min, max, step = 1, formatValue, onChange }) => {
  const pct =
    max > min
      ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
      : 0;

  return (
    <div className="flex items-center gap-3.5">
      <div className="relative flex h-6 w-[156px] items-center">
        <div className="h-[4px] w-full rounded-full bg-[#2E353E]">
          <div
            style={{ width: `${pct}%` }}
            className="h-full rounded-full bg-[#F5F7FA]"
          />
        </div>
        <div
          style={{ left: `${pct}%` }}
          className="pointer-events-none absolute top-1/2 h-[16px] w-[16px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.48)]"
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
      <span className="min-w-[44px] text-right text-[13px] font-medium text-[#F5F7FA] tabular-nums">
        {formatValue ? formatValue(value) : String(value)}
      </span>
    </div>
  );
};

/**
 * Action / File Picker Capsule Button (`52`, `54`)
 */
export const ActionCapsuleButton: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "secondary" | "primary" | "danger";
  disabled?: boolean;
  className?: string;
}> = ({
  children,
  onClick,
  variant = "secondary",
  disabled = false,
  className,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onClick?.();
    }}
    className={cn(
      "inline-flex h-[36px] items-center justify-center gap-1.5 rounded-full px-5 text-[13px] font-medium transition active:scale-[0.98]",
      variant === "primary" &&
        "bg-[#F5F7FA] font-semibold text-[#0E1318] hover:bg-white",
      variant === "secondary" &&
        "border border-white/[0.12] bg-[#20262E] text-[#F5F7FA] hover:border-white/[0.22] hover:bg-[#2A313B]",
      variant === "danger" &&
        "border border-[#FF5A5F]/35 bg-[#FF5A5F]/12 text-[#FF5A5F] hover:bg-[#FF5A5F]/20",
      disabled && "cursor-not-allowed opacity-45",
      className,
    )}
  >
    {children}
  </button>
);

/**
 * Subtitle `#AARRGGBB` Color Swatch Capsule (`51_settings_subtitle_style.png`)
 */
export function argbHexToCssRgba(argb: string): {
  cssColor: string;
  hexRgb: string;
} {
  const clean = argb.trim().replace(/^#/, "").toUpperCase();
  if (clean.length === 8) {
    const a = parseInt(clean.slice(0, 2), 16) / 255;
    const r = parseInt(clean.slice(2, 4), 16);
    const g = parseInt(clean.slice(4, 6), 16);
    const b = parseInt(clean.slice(6, 8), 16);
    if (
      !Number.isNaN(a) &&
      !Number.isNaN(r) &&
      !Number.isNaN(g) &&
      !Number.isNaN(b)
    ) {
      return {
        cssColor: `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`,
        hexRgb: `#${clean.slice(2, 8)}`,
      };
    }
  }
  if (clean.length === 6) {
    return { cssColor: `#${clean}`, hexRgb: `#${clean}` };
  }
  return { cssColor: "#FFFFFF", hexRgb: "#FFFFFF" };
}

export const ColorSwatchCapsule: React.FC<{
  value: string;
  onChange: (nextArgb: string) => void;
}> = ({ value, onChange }) => {
  const { cssColor, hexRgb } = argbHexToCssRgba(value);
  const alphaPrefix =
    value.replace(/^#/, "").length === 8
      ? value.replace(/^#/, "").slice(0, 2).toUpperCase()
      : "FF";

  return (
    <div className="flex items-center gap-2">
      <div className="relative flex h-[36px] items-center gap-2.5 rounded-full border border-white/[0.12] bg-[#20262E] px-3.5 hover:border-white/[0.22] transition">
        <label className="relative flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-white/25">
          <span
            style={{ backgroundColor: cssColor }}
            className="block h-full w-full rounded-full"
          />
          <input
            type="color"
            value={hexRgb}
            onChange={(e) => {
              const rgb = e.target.value.replace(/^#/, "").toUpperCase();
              const nextAlpha = alphaPrefix === "00" ? "FF" : alphaPrefix;
              onChange(`#${nextAlpha}${rgb}`);
            }}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          maxLength={9}
          className="w-[82px] bg-transparent font-mono text-[12.5px] text-[#F5F7FA] outline-none"
        />
      </div>
    </div>
  );
};
