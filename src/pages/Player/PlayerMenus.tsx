import React, { useState } from "react";
import { Check, ChevronRight, FolderPlus } from "lucide-react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { cn } from "@/lib/format";
import type {
  Anime4kPreset,
  MpvTrackItem,
  TrackSelection,
  VideoZoomMode,
} from "@/types";

export type OpenPlayerPopup =
  | null
  | "speed"
  | "audio"
  | "sub"
  | "secondarySub"
  | "settings";

export const SPEED_OPTIONS: number[] = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0];

export const ZOOM_MODE_OPTIONS: { value: VideoZoomMode; label: string }[] = [
  { value: "fit", label: "适应屏幕" },
  { value: "stretch", label: "拉伸" },
  { value: "crop", label: "裁剪" },
];

export const ANIME4K_HQ_OPTIONS: { value: Anime4kPreset; label: string }[] = [
  { value: "hq_a", label: "高清还原 Mode A (HQ)" },
  { value: "hq_b", label: "柔和还原 Mode B (HQ)" },
  { value: "hq_c", label: "降噪超分 Mode C (HQ)" },
  { value: "hq_aa", label: "强力还原 Mode A+A (HQ)" },
  { value: "hq_bb", label: "强力柔和 Mode B+B (HQ)" },
  { value: "hq_ca", label: "降噪+还原 Mode C+A (HQ)" },
];

export const ANIME4K_FAST_OPTIONS: { value: Anime4kPreset; label: string }[] = [
  { value: "fast_a", label: "快速还原 Mode A (Fast)" },
  { value: "fast_b", label: "快速柔和 Mode B (Fast)" },
  { value: "fast_c", label: "快速降噪 Mode C (Fast)" },
  { value: "fast_aa", label: "快速增强 Mode A+A (Fast)" },
  { value: "fast_bb", label: "快速柔化 Mode B+B (Fast)" },
  { value: "fast_ca", label: "快速降噪+还原 Mode C+A (Fast)" },
];

export function formatAnime4kShortBadge(preset: Anime4kPreset): string {
  switch (preset) {
    case "off":
      return "关闭";
    case "hq_a":
      return "高清 A";
    case "hq_b":
      return "高清 B";
    case "hq_c":
      return "高清 C";
    case "hq_aa":
      return "高清 A+A";
    case "hq_bb":
      return "高清 B+B";
    case "hq_ca":
      return "高清 C+A";
    case "fast_a":
      return "快速 A";
    case "fast_b":
      return "快速 B";
    case "fast_c":
      return "快速 C";
    case "fast_aa":
      return "快速 A+A";
    case "fast_bb":
      return "快速 B+B";
    case "fast_ca":
      return "快速 C+A";
    default:
      return "关闭";
  }
}

export function formatAnime4kFullName(preset: Anime4kPreset): string {
  switch (preset) {
    case "off":
      return "关闭";
    case "hq_a":
      return "高清还原 Mode A (HQ)";
    case "hq_b":
      return "柔和还原 Mode B (HQ)";
    case "hq_c":
      return "降噪超分 Mode C (HQ)";
    case "hq_aa":
      return "强力还原 Mode A+A (HQ)";
    case "hq_bb":
      return "强力柔和 Mode B+B (HQ)";
    case "hq_ca":
      return "降噪+还原 Mode C+A (HQ)";
    case "fast_a":
      return "快速还原 Mode A (Fast)";
    case "fast_b":
      return "快速柔和 Mode B (Fast)";
    case "fast_c":
      return "快速降噪 Mode C (Fast)";
    case "fast_aa":
      return "快速增强 Mode A+A (Fast)";
    case "fast_bb":
      return "快速柔化 Mode B+B (Fast)";
    case "fast_ca":
      return "快速降噪+还原 Mode C+A (Fast)";
    default:
      return String(preset);
  }
}

export function formatTrackLabel(track: MpvTrackItem): string {
  const parts: string[] = [];
  if (track.title && track.title.trim()) {
    parts.push(track.title.trim());
  } else if (track.lang && track.lang.trim()) {
    parts.push(track.lang.toUpperCase());
  } else {
    parts.push(`轨道 #${track.id}`);
  }

  const meta: string[] = [];
  if (track.lang && track.title && !track.title.toLowerCase().includes(track.lang.toLowerCase())) {
    meta.push(track.lang.toUpperCase());
  }
  if (track.codec) {
    meta.push(track.codec.toUpperCase());
  }
  if (track.isDefault) {
    meta.push("默认");
  }
  if (track.isExternal) {
    meta.push("外挂");
  }

  if (meta.length > 0) {
    parts.push(`(${meta.join(" · ")})`);
  }
  return parts.join(" ");
}

const MENU_SURFACE_CLASS =
  "rounded-[14px] border border-white/[0.12] bg-[#12161C]/[0.88] p-2 text-[#F5F7FA] shadow-[0_12px_32px_rgba(0,0,0,0.52),0_2px_8px_rgba(0,0,0,0.3)] backdrop-blur-2xl select-none";

interface SpeedPopupProps {
  currentSpeed: number;
  onSelectSpeed: (speed: number) => void;
}

export const PlayerSpeedPopup: React.FC<SpeedPopupProps> = ({
  currentSpeed,
  onSelectSpeed,
}) => {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={cn(MENU_SURFACE_CLASS, "w-[128px]")}
    >
      <div className="px-2.5 pt-1 pb-1.5 text-[12px] font-semibold text-white/55">
        播放倍速
      </div>
      <div className="space-y-0.5">
        {SPEED_OPTIONS.map((spd) => {
          const active = Math.abs(currentSpeed - spd) < 0.03;
          return (
            <button
              key={spd}
              type="button"
              onClick={() => onSelectSpeed(spd)}
              className={cn(
                "flex h-[32px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] font-medium tabular-nums transition",
                active
                  ? "bg-white/[0.12] text-white"
                  : "text-white/85 hover:bg-white/[0.07] hover:text-white",
              )}
            >
              <span>
                {Number.isInteger(spd)
                  ? `${spd.toFixed(1)}x`
                  : `${Number(spd.toFixed(2))}x`}
              </span>
              {active && <Check className="h-3.5 w-3.5 text-white" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface TrackPopupProps {
  title: string;
  tracks: MpvTrackItem[];
  activeId: number | null;
  onSelect: (selection: TrackSelection) => void;
  allowExternalSubLoad?: boolean;
  onLoadExternalSubtitle?: (filePath: string) => void;
}

export const PlayerTrackPopup: React.FC<TrackPopupProps> = ({
  title,
  tracks,
  activeId,
  onSelect,
  allowExternalSubLoad = false,
  onLoadExternalSubtitle,
}) => {
  const isOff = activeId === null || activeId <= 0;

  const handlePickSubtitleFile = async () => {
    try {
      const picked = await openFileDialog({
        multiple: false,
        directory: false,
        filters: [
          {
            name: "字幕文件",
            extensions: ["srt", "ass", "ssa", "vtt", "sub", "sup"],
          },
        ],
      });
      if (typeof picked === "string" && picked.trim()) {
        onLoadExternalSubtitle?.(picked);
      }
    } catch {
      // ignore user cancel or non-Tauri browser preview
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={cn(MENU_SURFACE_CLASS, "w-[256px] max-h-[340px] flex flex-col")}
    >
      <div className="px-2.5 pt-1 pb-1.5 text-[12px] font-semibold text-white/55">
        {title}
      </div>
      <div className="overflow-y-auto space-y-0.5 pr-0.5">
        {/* First option is ALWAYS `关闭` (`00_设计稿说明.md` §6.4) */}
        <button
          type="button"
          onClick={() => onSelect({ kind: "off" })}
          className={cn(
            "flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-left text-[12.5px] transition",
            isOff
              ? "bg-white/[0.12] font-medium text-white"
              : "text-white/85 hover:bg-white/[0.07] hover:text-white",
          )}
        >
          <span>关闭</span>
          {isOff && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
        </button>

        {tracks.map((track) => {
          const active = activeId !== null && activeId === track.id;
          return (
            <button
              key={`${track.trackType}-${track.id}`}
              type="button"
              onClick={() => onSelect({ kind: "id", id: track.id })}
              className={cn(
                "flex min-h-[34px] w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-[12.5px] transition",
                active
                  ? "bg-white/[0.12] font-medium text-white"
                  : "text-white/85 hover:bg-white/[0.07] hover:text-white",
              )}
            >
              <span className="line-clamp-1">{formatTrackLabel(track)}</span>
              {active && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
            </button>
          );
        })}
      </div>

      {allowExternalSubLoad && (
        <>
          <div className="my-1.5 h-px bg-white/[0.08]" />
          <button
            type="button"
            onClick={() => void handlePickSubtitleFile()}
            className="flex h-[34px] w-full items-center gap-2 rounded-[9px] px-2.5 text-left text-[12.5px] text-white/85 hover:bg-white/[0.07] hover:text-white transition"
          >
            <FolderPlus className="h-3.5 w-3.5 text-white/70" />
            <span>加载外部字幕...</span>
          </button>
        </>
      )}
    </div>
  );
};

interface SettingsPopupProps {
  zoomMode: VideoZoomMode;
  shaderPreset: Anime4kPreset;
  danmakuEnabled: boolean;
  danmakuCount: number;
  statsEnabled: boolean;
  onChangeZoomMode: (mode: VideoZoomMode) => void;
  onChangeShaderPreset: (preset: Anime4kPreset) => void;
  onOpenSubtitleModal: () => void;
  onOpenDanmakuModal: () => void;
  onToggleStats: () => void;
}

/**
 * Right-aligned upward Settings Popup (`56_player_settings_menu.png`)
 * with left-cascading Zoom (`57`) & Anime4K (`58`) submenus.
 */
export const PlayerSettingsPopup: React.FC<SettingsPopupProps> = ({
  zoomMode,
  shaderPreset,
  danmakuEnabled,
  danmakuCount,
  statsEnabled,
  onChangeZoomMode,
  onChangeShaderPreset,
  onOpenSubtitleModal,
  onOpenDanmakuModal,
  onToggleStats,
}) => {
  const [activeSubmenu, setActiveSubmenu] = useState<"zoom" | "anime4k" | null>(null);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={cn(
        MENU_SURFACE_CLASS,
        "fixed right-[24px] bottom-[72px] z-30 w-[184px]",
      )}
    >
      <div className="px-2.5 pt-1.5 pb-2 text-[13px] font-bold text-[#F5F7FA]">
        设置
      </div>

      <div className="space-y-0.5">
        {/* 1. 缩放模式 › (`57_player_zoom_submenu.png`) */}
        <div
          onMouseEnter={() => setActiveSubmenu("zoom")}
          className="relative"
        >
          <button
            type="button"
            onClick={() =>
              setActiveSubmenu((prev) => (prev === "zoom" ? null : "zoom"))
            }
            className={cn(
              "flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] transition",
              activeSubmenu === "zoom"
                ? "bg-white/[0.12] text-white"
                : "text-[#F5F7FA] hover:bg-white/[0.08]",
            )}
          >
            <span>缩放模式</span>
            <ChevronRight className="h-3.5 w-3.5 text-white/70" />
          </button>

          {activeSubmenu === "zoom" && (
            <div
              className={cn(
                MENU_SURFACE_CLASS,
                "absolute right-[calc(100%+8px)] top-0 w-[112px] space-y-0.5",
              )}
            >
              {ZOOM_MODE_OPTIONS.map((opt) => {
                const selected = zoomMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeZoomMode(opt.value)}
                    className={cn(
                      "flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] transition",
                      selected
                        ? "bg-white/[0.14] font-medium text-white"
                        : "text-white/85 hover:bg-white/[0.07] hover:text-white",
                    )}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Anime4K › (`58_player_anime4k_submenu.png`) */}
        <div
          onMouseEnter={() => setActiveSubmenu("anime4k")}
          className="relative"
        >
          <button
            type="button"
            onClick={() =>
              setActiveSubmenu((prev) => (prev === "anime4k" ? null : "anime4k"))
            }
            className={cn(
              "flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] transition",
              activeSubmenu === "anime4k"
                ? "bg-white/[0.12] text-white"
                : "text-[#F5F7FA] hover:bg-white/[0.08]",
            )}
          >
            <span>Anime4K</span>
            <span className="flex items-center gap-1">
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
                  shaderPreset !== "off"
                    ? "bg-[#F5F7FA] font-semibold text-[#0E1318]"
                    : "text-white/55",
                )}
              >
                {formatAnime4kShortBadge(shaderPreset)}
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-white/70" />
            </span>
          </button>

          {activeSubmenu === "anime4k" && (
            <div
              className={cn(
                MENU_SURFACE_CLASS,
                "absolute right-[calc(100%+8px)] bottom-[-68px] w-[272px] max-h-[490px] overflow-y-auto space-y-0.5",
              )}
            >
              {/* 关闭 */}
              <button
                type="button"
                onClick={() => onChangeShaderPreset("off")}
                className={cn(
                  "flex h-[32px] w-full items-center justify-between gap-2 rounded-[9px] px-2.5 text-[12.5px] transition",
                  shaderPreset === "off"
                    ? "bg-white/[0.14] font-medium text-white"
                    : "text-white/85 hover:bg-white/[0.07] hover:text-white",
                )}
              >
                <span className="whitespace-nowrap">关闭</span>
                {shaderPreset === "off" && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-white" />
                )}
              </button>

              {/* 6 HQ Presets */}
              {ANIME4K_HQ_OPTIONS.map((opt) => {
                const selected = shaderPreset === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeShaderPreset(opt.value)}
                    className={cn(
                      "flex h-[32px] w-full items-center justify-between gap-2 rounded-[9px] px-2.5 text-[12.5px] transition",
                      selected
                        ? "bg-white/[0.14] font-medium text-white"
                        : "text-white/85 hover:bg-white/[0.07] hover:text-white",
                    )}
                  >
                    <span className="whitespace-nowrap">{opt.label}</span>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-white" />
                    )}
                  </button>
                );
              })}

              <div className="my-1.5 h-px bg-white/[0.08]" />

              {/* 6 Fast Presets */}
              {ANIME4K_FAST_OPTIONS.map((opt) => {
                const selected = shaderPreset === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeShaderPreset(opt.value)}
                    className={cn(
                      "flex h-[32px] w-full items-center justify-between gap-2 rounded-[9px] px-2.5 text-[12.5px] transition",
                      selected
                        ? "bg-white/[0.14] font-medium text-white"
                        : "text-white/85 hover:bg-white/[0.07] hover:text-white",
                    )}
                  >
                    <span className="whitespace-nowrap">{opt.label}</span>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-white" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. 字幕设置 (`59`–`60`) */}
        <button
          type="button"
          onMouseEnter={() => setActiveSubmenu(null)}
          onClick={onOpenSubtitleModal}
          className="flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] text-[#F5F7FA] hover:bg-white/[0.08] transition"
        >
          <span>字幕设置</span>
        </button>

        {/* 4. 弹幕设置 (`56_player_settings_menu.png` & `61_player_danmaku_settings.png`) */}
        <button
          type="button"
          onMouseEnter={() => setActiveSubmenu(null)}
          onClick={onOpenDanmakuModal}
          className="flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] text-[#F5F7FA] hover:bg-white/[0.08] transition"
        >
          <span>弹幕设置</span>
          <span className="text-[11px] text-white/55 tabular-nums">
            {!danmakuEnabled
              ? "关闭"
              : danmakuCount > 0
                ? `${danmakuCount}条`
                : "开启"}
          </span>
        </button>

        {/* 5. 统计信息 (`62`) */}
        <button
          type="button"
          onMouseEnter={() => setActiveSubmenu(null)}
          onClick={onToggleStats}
          className={cn(
            "flex h-[34px] w-full items-center justify-between rounded-[9px] px-2.5 text-[12.5px] transition",
            statsEnabled
              ? "bg-white/[0.12] font-medium text-white"
              : "text-[#F5F7FA] hover:bg-white/[0.08]",
          )}
        >
          <span>统计信息</span>
          {statsEnabled && <Check className="h-3.5 w-3.5 text-white" />}
        </button>
      </div>
    </div>
  );
};
