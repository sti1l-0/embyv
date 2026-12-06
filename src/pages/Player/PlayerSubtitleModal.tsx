import React, { useState } from "react";
import { Check, ChevronDown, Minus, Plus, X } from "lucide-react";
import { cn } from "@/lib/format";
import type { SubtitleRuntimeOverrides } from "@/types";

export interface SubtitleRuntimeState {
  fontFamily: string;
  delaySeconds: number;
  secondaryDelaySeconds: number;
  fontSize: number;
  position: number;
  secondaryPosition: number;
  outlineSize: number;
  scale: number;
  assOverrideStrip: boolean;
}

const FONT_OPTIONS = [
  "Microsoft YaHei UI",
  "HarmonyOS Sans SC",
  "PingFang SC",
  "Source Han Sans SC",
  "LXGW WenKai",
  "SimHei",
  "Aldhabi",
  "Arial",
];

interface ModalRangeRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
}

const ModalRangeRow: React.FC<ModalRangeRowProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  formatValue,
  onChange,
}) => {
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;

  return (
    <div>
      <div className="mb-2.5 text-[12px] font-medium text-white/75">{label}</div>
      <div className="flex items-center gap-3.5">
        <div className="relative flex flex-1 items-center h-5">
          <div className="h-[4px] w-full rounded-full bg-[#2E353E]">
            <div
              style={{ width: `${pct}%` }}
              className="h-full rounded-full bg-[#F5F7FA]"
            />
          </div>
          <div
            style={{ left: `${pct}%` }}
            className="pointer-events-none absolute top-1/2 h-[15px] w-[15px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.5)]"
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
        <span className="w-10 text-right text-[12.5px] font-medium text-[#F5F7FA] tabular-nums">
          {formatValue ? formatValue(value) : String(value)}
        </span>
      </div>
    </div>
  );
};

interface PlayerSubtitleModalProps {
  state: SubtitleRuntimeState;
  onUpdate: (next: SubtitleRuntimeState, patch: SubtitleRuntimeOverrides) => void;
  onClose: () => void;
}

/**
 * 2-Page Subtitle Tuning Modal (`59_player_subtitle_settings_1.png` & `60_player_subtitle_settings_2.png`)
 */
export const PlayerSubtitleModal: React.FC<PlayerSubtitleModalProps> = ({
  state,
  onUpdate,
  onClose,
}) => {
  const [page, setPage] = useState<1 | 2>(1);
  const [fontOpen, setFontOpen] = useState(false);
  const [assOpen, setAssOpen] = useState(false);

  const adjustDelay = (isSecondary: boolean, delta: number) => {
    if (isSecondary) {
      const nextDelay = Math.round((state.secondaryDelaySeconds + delta) * 10) / 10;
      const next = { ...state, secondaryDelaySeconds: nextDelay };
      onUpdate(next, { secondaryDelaySeconds: nextDelay });
    } else {
      const nextDelay = Math.round((state.delaySeconds + delta) * 10) / 10;
      const next = { ...state, delaySeconds: nextDelay };
      onUpdate(next, { delaySeconds: nextDelay });
    }
  };

  return (
    <div
      onClick={onClose}
      onDoubleClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-40 grid place-items-center bg-black/35 select-none"
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          setFontOpen(false);
          setAssOpen(false);
        }}
        className="w-[364px] rounded-[20px] border border-white/[0.12] bg-[#161B22]/96 p-[22px] text-[#F5F7FA] shadow-[0_24px_64px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
      >
        {/* Header: `字幕设置` + Circular `[ 1  2 ]` pill + `✕` (`59` & `60`) */}
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-[17px] font-bold text-[#F5F7FA]">字幕设置</h2>
            <div className="inline-flex h-[30px] items-center gap-0.5 rounded-full border border-white/[0.10] bg-[#20262E] p-[3px]">
              <button
                type="button"
                onClick={() => setPage(1)}
                className={cn(
                  "flex h-[24px] w-[24px] items-center justify-center rounded-full text-[12px] font-semibold transition",
                  page === 1
                    ? "bg-[#434A54] text-white"
                    : "text-white/65 hover:text-white",
                )}
              >
                1
              </button>
              <button
                type="button"
                onClick={() => setPage(2)}
                className={cn(
                  "flex h-[24px] w-[24px] items-center justify-center rounded-full text-[12px] font-semibold transition",
                  page === 2
                    ? "bg-[#434A54] text-white"
                    : "text-white/65 hover:text-white",
                )}
              >
                2
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭字幕设置"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/80 hover:bg-[#2A313B] hover:text-white transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {page === 1 ? (
          <div className="space-y-4">
            {/* 字幕字体 */}
            <div className="relative">
              <div className="mb-1.5 text-[12px] font-medium text-white/75">字幕字体</div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFontOpen((v) => !v);
                }}
                className="flex h-[38px] w-full items-center justify-between rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] text-[#F5F7FA] hover:bg-[#2A313B] transition"
              >
                <span className="truncate">{state.fontFamily}</span>
                <ChevronDown className="h-4 w-4 text-white/65" />
              </button>

              {fontOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-0 right-0 top-[66px] z-50 max-h-[210px] overflow-y-auto rounded-[14px] border border-white/[0.12] bg-[#1A1F26] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
                >
                  {FONT_OPTIONS.map((font) => {
                    const active = state.fontFamily === font;
                    return (
                      <button
                        key={font}
                        type="button"
                        onClick={() => {
                          const next = { ...state, fontFamily: font };
                          onUpdate(next, { fontFamily: font });
                          setFontOpen(false);
                        }}
                        className={cn(
                          "flex h-[32px] w-full items-center justify-between rounded-[9px] px-3 text-left text-[12.5px] transition",
                          active
                            ? "bg-white/[0.12] font-medium text-white"
                            : "text-white/80 hover:bg-white/[0.06] hover:text-white",
                        )}
                      >
                        <span>{font}</span>
                        {active && <Check className="h-3.5 w-3.5 text-white" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 字幕同步 (`[-] [ 0.0s ] [+]`) */}
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-white/75">字幕同步</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustDelay(false, -0.1)}
                  className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/85 hover:bg-[#2A313B] hover:text-white transition"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <div className="flex h-[36px] flex-1 items-center justify-between rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] font-medium text-[#F5F7FA] tabular-nums">
                  <span>
                    {state.delaySeconds > 0 ? `+${state.delaySeconds.toFixed(1)}` : state.delaySeconds.toFixed(1)}s
                  </span>
                  {state.delaySeconds !== 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...state, delaySeconds: 0 };
                        onUpdate(next, { delaySeconds: 0 });
                      }}
                      className="text-[11px] text-white/55 hover:text-white"
                    >
                      重置
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => adjustDelay(false, 0.1)}
                  className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/85 hover:bg-[#2A313B] hover:text-white transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 字幕大小 */}
            <ModalRangeRow
              label="字幕大小"
              value={state.fontSize}
              min={20}
              max={100}
              step={1}
              onChange={(fontSize) => {
                const next = { ...state, fontSize };
                onUpdate(next, { fontSize });
              }}
            />

            {/* 字幕位置 */}
            <ModalRangeRow
              label="字幕位置"
              value={state.position}
              min={0}
              max={150}
              step={1}
              onChange={(position) => {
                const next = { ...state, position };
                onUpdate(next, { position });
              }}
            />

            {/* 字幕描边 */}
            <ModalRangeRow
              label="字幕描边"
              value={Math.round(state.outlineSize)}
              min={0}
              max={10}
              step={1}
              onChange={(outlineSize) => {
                const rounded = Math.round(outlineSize);
                const next = { ...state, outlineSize: rounded };
                onUpdate(next, { outlineSize: rounded });
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            {/* 次字幕同步 (`60_player_subtitle_settings_2.png`) */}
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-white/75">字幕同步</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustDelay(true, -0.1)}
                  className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/85 hover:bg-[#2A313B] hover:text-white transition"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <div className="flex h-[36px] flex-1 items-center justify-between rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] font-medium text-[#F5F7FA] tabular-nums">
                  <span>
                    {state.secondaryDelaySeconds > 0
                      ? `+${state.secondaryDelaySeconds.toFixed(1)}`
                      : state.secondaryDelaySeconds.toFixed(1)}
                    s
                  </span>
                  {state.secondaryDelaySeconds !== 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...state, secondaryDelaySeconds: 0 };
                        onUpdate(next, { secondaryDelaySeconds: 0 });
                      }}
                      className="text-[11px] text-white/55 hover:text-white"
                    >
                      重置
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => adjustDelay(true, 0.1)}
                  className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/85 hover:bg-[#2A313B] hover:text-white transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 次字幕位置 */}
            <ModalRangeRow
              label="字幕位置"
              value={state.secondaryPosition}
              min={0}
              max={100}
              step={1}
              onChange={(secondaryPosition) => {
                const next = { ...state, secondaryPosition };
                onUpdate(next, { secondaryPosition });
              }}
            />

            {/* 字幕缩放 */}
            <ModalRangeRow
              label="字幕缩放"
              value={state.scale}
              min={0.5}
              max={2.5}
              step={0.1}
              formatValue={(v) => `${v.toFixed(1)}x`}
              onChange={(scale) => {
                const rounded = Math.round(scale * 10) / 10;
                const next = { ...state, scale: rounded };
                onUpdate(next, { scale: rounded });
              }}
            />

            {/* 强制覆盖 ASS/SSA 字幕 */}
            <div className="relative">
              <div className="mb-1.5 text-[12px] font-medium text-white/75">
                强制覆盖 ASS/SSA 字幕
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAssOpen((v) => !v);
                }}
                className="flex h-[38px] w-full items-center justify-between rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] text-[#F5F7FA] hover:bg-[#2A313B] transition"
              >
                <span>{state.assOverrideStrip ? "Strip" : "Yes (保留特效)"}</span>
                <ChevronDown className="h-4 w-4 text-white/65" />
              </button>

              {assOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-0 right-0 top-[66px] z-50 rounded-[14px] border border-white/[0.12] bg-[#1A1F26] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
                >
                  {[
                    { value: true, label: "Strip" },
                    { value: false, label: "Yes (保留特效)" },
                  ].map((opt) => {
                    const active = state.assOverrideStrip === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          const next = { ...state, assOverrideStrip: opt.value };
                          onUpdate(next, { assOverrideStrip: opt.value });
                          setAssOpen(false);
                        }}
                        className={cn(
                          "flex h-[32px] w-full items-center justify-between rounded-[9px] px-3 text-left text-[12.5px] transition",
                          active
                            ? "bg-white/[0.12] font-medium text-white"
                            : "text-white/80 hover:bg-white/[0.06] hover:text-white",
                        )}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="h-3.5 w-3.5 text-white" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer primary white `[ 确定 ]` button (`59` & `60`) */}
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-[36px] min-w-[78px] rounded-full bg-[#F5F7FA] px-5 text-[13px] font-semibold text-[#0E1318] hover:bg-white active:scale-[0.98] transition"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
};
