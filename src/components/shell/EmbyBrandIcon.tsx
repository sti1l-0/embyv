import React, { useState } from "react";
import { cn } from "@/lib/format";

interface EmbyBrandIconProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Rotated green diamond badge with white play triangle (`01_home.png`, `36_user_server_panel.png`, `38_add_server_dialog.png`)
 */
export const EmbyBrandIcon: React.FC<EmbyBrandIconProps> = ({
  size = "md",
  className,
}) => {
  const dims =
    size === "sm"
      ? "h-4 w-4 rounded-[4px]"
      : size === "lg"
        ? "h-6 w-6 rounded-[6px]"
        : "h-[18px] w-[18px] rounded-[4.5px]";

  const svgSize = size === "sm" ? 7 : size === "lg" ? 10 : 8;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 rotate-45 items-center justify-center bg-[#52B54B] shadow-[0_1px_4px_rgba(82,181,75,0.35)]",
        dims,
        className,
      )}
    >
      <svg
        width={svgSize}
        height={svgSize}
        viewBox="0 0 10 10"
        fill="none"
        className="-rotate-45 translate-x-[0.5px]"
      >
        <path d="M2.2 1.4L8.6 5L2.2 8.6V1.4Z" fill="#FFFFFF" />
      </svg>
    </span>
  );
};

export interface EmbyvAppIconProps {
  /** Logical pixel size (default: `32`) */
  size?: number;
  className?: string;
}

/**
 * Official Embyv transparent dark-glass squircle application icon (`/embyv-icon.png`)
 * with crisp `rounded-[22%]` vector fallback if image is not yet loaded.
 */
export const EmbyvAppIcon: React.FC<EmbyvAppIconProps> = ({
  size = 32,
  className,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        style={{ width: size, height: size }}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-[22%] border border-white/[0.14] bg-gradient-to-br from-[#1B2430] to-[#0E141C] shadow-lg",
          className,
        )}
      >
        <EmbyBrandIcon size={size >= 48 ? "lg" : size <= 20 ? "sm" : "md"} />
      </span>
    );
  }

  return (
    <img
      src="/embyv-icon.png"
      alt="Embyv"
      width={size}
      height={size}
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={cn(
        "shrink-0 rounded-[22%] object-contain select-none",
        className,
      )}
    />
  );
};
