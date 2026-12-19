import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  FolderOpen,
  Layers,
  Loader2,
  Minus,
  Plus,
  Search,
  Send,
  ShieldBan,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { danmakuApi } from "@/services";
import { cn } from "@/lib/format";
import type {
  DanmakuLoadResult,
  DanmakuMatchCandidate,
  DanmakuOutlineStyle,
  DanmakuSettings,
} from "@/types";

const DANMAKU_FONT_OPTIONS = [
  "Microsoft YaHei UI",
  "HarmonyOS Sans SC",
  "PingFang SC",
  "Source Han Sans SC",
  "LXGW WenKai",
  "SimHei",
  "Aldhabi",
  "Arial",
];

function renderProviderBadge(provider?: string): {
  label: string;
  className: string;
} {
  switch (provider) {
    case "bilibili_pgc":
      return {
        label: "B站番剧",
        className:
          "border border-[#FB7299]/35 bg-[#FB7299]/18 text-[#FF8EB0]",
      };
    case "bilibili_ugc":
      return {
        label: "B站视频",
        className:
          "border border-[#00AEEC]/35 bg-[#00AEEC]/18 text-[#63D2FF]",
      };
    case "dandanplay":
      return {
        label: "弹弹Play",
        className:
          "border border-[#52B54B]/35 bg-[#52B54B]/18 text-[#7EE276]",
      };
    default:
      return {
        label: "在线源",
        className: "border border-white/15 bg-white/10 text-white/75",
      };
  }
}

interface DanmakuRangeRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
}

const DanmakuRangeRow: React.FC<DanmakuRangeRowProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  formatValue,
  onChange,
}) => {
  const pct =
    max > min
      ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
      : 0;

  return (
    <div>
      <div className="mb-2 text-[12px] font-medium text-white/75">{label}</div>
      <div className="flex items-center gap-3.5">
        <div className="relative flex h-5 flex-1 items-center">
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
        <span className="w-11 text-right text-[12.5px] font-medium text-[#F5F7FA] tabular-nums">
          {formatValue ? formatValue(value) : String(value)}
        </span>
      </div>
    </div>
  );
};

interface PlayerDanmakuModalProps {
  settings: DanmakuSettings;
  matchedInfo: {
    matched: boolean;
    animeTitle: string | null;
    episodeTitle: string | null;
    count: number;
    sourceLabel?: string;
    statusMessage?: string | null;
  };
  blockedCount?: number;
  mergedCount?: number;
  isAutoMatching?: boolean;
  danmakuError?: string | null;
  initialCandidates?: DanmakuMatchCandidate[];
  defaultKeyword?: string;
  onPatchSettings: (patch: Partial<DanmakuSettings>) => void;
  onDanmakuLoaded: (
    result: DanmakuLoadResult,
    labelNotice: string,
    options?: { merge?: boolean; episodeId?: number },
  ) => void;
  onInjectTestDanmaku: () => void;
  onClose: () => void;
}

const DISPLAY_AREA_OPTIONS = [
  { label: "1/4屏", value: 0.25 },
  { label: "半屏", value: 0.5 },
  { label: "3/4屏", value: 0.75 },
  { label: "全屏", value: 1.0 },
];

const OUTLINE_STYLE_OPTIONS: Array<{ label: string; value: DanmakuOutlineStyle }> = [
  { label: "标准描边", value: "stroke" },
  { label: "粗描边", value: "heavy" },
  { label: "投影", value: "shadow" },
  { label: "无", value: "none" },
];

/**
 * 3-Page Player Danmaku Modal (Styles & Sync / Type & Keyword Blocking / Multi-Source Search & Merge)
 */
export const PlayerDanmakuModal: React.FC<PlayerDanmakuModalProps> = ({
  settings,
  matchedInfo,
  blockedCount = 0,
  mergedCount = 0,
  isAutoMatching = false,
  danmakuError,
  initialCandidates = [],
  defaultKeyword = "",
  onPatchSettings,
  onDanmakuLoaded,
  onInjectTestDanmaku,
  onClose,
}) => {
  const [page, setPage] = useState<1 | 2 | 3>(1);
  const [fontOpen, setFontOpen] = useState(false);
  const [newRuleInput, setNewRuleInput] = useState("");

  const [keyword, setKeyword] = useState(defaultKeyword);
  const [candidates, setCandidates] =
    useState<DanmakuMatchCandidate[]>(initialCandidates);
  const [searching, setSearching] = useState(false);
  const [loadingEpId, setLoadingEpId] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const autoSearchedRef = useRef(false);

  useEffect(() => {
    if (defaultKeyword && !keyword.trim()) {
      setKeyword(defaultKeyword);
    }
  }, [defaultKeyword, keyword]);

  useEffect(() => {
    if (initialCandidates.length > 0 && candidates.length === 0) {
      setCandidates(initialCandidates);
    }
  }, [candidates.length, initialCandidates]);

  const adjustDelay = (delta: number) => {
    const nextDelay = Math.round((settings.delaySeconds + delta) * 10) / 10;
    onPatchSettings({ delaySeconds: nextDelay });
  };

  const runSearch = useCallback(async (searchKw: string) => {
    const trimmed = searchKw.trim();
    if (!trimmed) return;
    setSearching(true);
    setLocalError(null);
    try {
      const list = await danmakuApi.search(trimmed);
      setCandidates(list);
      if (list.length === 0) {
        setLocalError("未搜索到匹配的 B站 / 弹弹Play 剧集候选，请尝试简化关键词");
      }
    } catch (err: unknown) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "弹幕搜索请求失败，请检查网络连接";
      setLocalError(msg);
    } finally {
      setSearching(false);
    }
  }, []);

  // Auto-trigger search when switching to Tab 3 if no candidates exist yet
  useEffect(() => {
    if (
      page === 3 &&
      !autoSearchedRef.current &&
      candidates.length === 0 &&
      keyword.trim() &&
      keyword.trim() !== "正在播放"
    ) {
      autoSearchedRef.current = true;
      void runSearch(keyword);
    }
  }, [candidates.length, keyword, page, runSearch]);

  const handleAddKeywordRule = () => {
    const trimmed = newRuleInput.trim();
    if (!trimmed) return;
    const existing = settings.blockedKeywords ?? [];
    if (!existing.includes(trimmed)) {
      onPatchSettings({ blockedKeywords: [...existing, trimmed] });
    }
    setNewRuleInput("");
  };

  const handleRemoveKeywordRule = (rule: string) => {
    const existing = settings.blockedKeywords ?? [];
    onPatchSettings({
      blockedKeywords: existing.filter((item) => item !== rule),
    });
  };

  const handleSelectCandidate = async (
    candidate: DanmakuMatchCandidate,
    merge = false,
  ) => {
    setLoadingEpId(candidate.episodeId);
    setLocalError(null);
    try {
      const res = await danmakuApi.loadEpisode({
        episodeId: candidate.episodeId,
        animeTitle: candidate.animeTitle,
        episodeTitle: candidate.episodeTitle,
      });
      if (!settings.enabled) {
        onPatchSettings({ enabled: true });
      }
      if (res.comments.length === 0) {
        setLocalError(
          res.statusMessage || "该候选条目暂无弹幕内容，可尝试列表中的其他分集",
        );
      }
      onDanmakuLoaded(
        res,
        res.comments.length > 0
          ? `${merge ? "已合并弹幕" : "已加载弹幕"}：${candidate.animeTitle} ${candidate.episodeTitle} (${res.comments.length} 条)`
          : res.statusMessage || "该条目返回 0 条弹幕",
        { merge, episodeId: candidate.episodeId },
      );
    } catch (err: unknown) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "加载该集弹幕失败";
      setLocalError(msg);
    } finally {
      setLoadingEpId(null);
    }
  };

  const handleImportLocalXml = async () => {
    setLocalError(null);
    try {
      const picked = await openFileDialog({
        multiple: false,
        directory: false,
        filters: [
          {
            name: "Bilibili XML 弹幕文件",
            extensions: ["xml"],
          },
        ],
      });
      if (typeof picked === "string" && picked.trim()) {
        const res = await danmakuApi.parseXml(picked.trim(), false);
        if (!settings.enabled) {
          onPatchSettings({ enabled: true });
        }
        onDanmakuLoaded(
          res,
          `已导入本地 XML 弹幕 (${res.comments.length} 条)`,
        );
      }
    } catch (err: unknown) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "";
      if (msg) setLocalError(msg);
    }
  };

  const displayDiagnostic =
    localError ||
    (matchedInfo.count === 0
      ? danmakuError || matchedInfo.statusMessage || null
      : null);

  return (
    <div
      onClick={onClose}
      onDoubleClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-45 grid place-items-center bg-black/35 select-none"
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          setFontOpen(false);
        }}
        className="w-[396px] rounded-[20px] border border-white/[0.12] bg-[#161B22]/96 p-[22px] text-[#F5F7FA] shadow-[0_24px_64px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
      >
        {/* Header: `弹幕设置` + 3-page circular `[ 1  2  3 ]` tabs + `✕` */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-[17px] font-bold text-[#F5F7FA]">弹幕设置</h2>
            <div className="inline-flex h-[30px] items-center gap-0.5 rounded-full border border-white/[0.10] bg-[#20262E] p-[3px]">
              <button
                type="button"
                onClick={() => setPage(1)}
                title="样式、区域与同步"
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
                title="类型屏蔽、关键词屏蔽与密度"
                className={cn(
                  "flex h-[24px] w-[24px] items-center justify-center rounded-full text-[12px] font-semibold transition",
                  page === 2
                    ? "bg-[#434A54] text-white"
                    : "text-white/65 hover:text-white",
                )}
              >
                2
              </button>
              <button
                type="button"
                onClick={() => setPage(3)}
                title="在线弹幕源匹配、多源合并与本地 XML 导入"
                className={cn(
                  "flex h-[24px] w-[24px] items-center justify-center rounded-full text-[12px] font-semibold transition",
                  page === 3
                    ? "bg-[#434A54] text-white"
                    : "text-white/65 hover:text-white",
                )}
              >
                3
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹幕设置"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/80 hover:bg-[#2A313B] hover:text-white transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {page === 1 ? (
          <div className="space-y-3.5">
            <div className="max-h-[400px] space-y-3.5 overflow-y-auto pr-1">
              {/* 弹幕字体 */}
              <div className="relative">
                <div className="mb-1.5 text-[12px] font-medium text-white/75">
                  弹幕字体
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFontOpen((v) => !v);
                  }}
                  className="flex h-[36px] w-full items-center justify-between rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] text-[#F5F7FA] hover:bg-[#2A313B] transition"
                >
                  <span className="truncate">{settings.fontFamily}</span>
                  <ChevronDown className="h-4 w-4 text-white/65" />
                </button>

                {fontOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 right-0 top-[62px] z-50 max-h-[190px] overflow-y-auto rounded-[14px] border border-white/[0.12] bg-[#1A1F26] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
                  >
                    {DANMAKU_FONT_OPTIONS.map((font) => {
                      const active = settings.fontFamily === font;
                      return (
                        <button
                          key={font}
                          type="button"
                          onClick={() => {
                            onPatchSettings({ fontFamily: font });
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

              {/* 描边样式 & 字重 */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-white/75">
                  <span>文字描边样式</span>
                  <button
                    type="button"
                    onClick={() =>
                      onPatchSettings({
                        fontWeight: (settings.fontWeight || 600) >= 700 ? 400 : (settings.fontWeight || 600) + 100,
                      })
                    }
                    className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-white/80 hover:bg-white/[0.14] transition"
                  >
                    字重 {settings.fontWeight || 600}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {OUTLINE_STYLE_OPTIONS.map((opt) => {
                    const active = (settings.outlineStyle || "stroke") === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onPatchSettings({ outlineStyle: opt.value })}
                        className={cn(
                          "h-[30px] rounded-full border text-[11.5px] font-medium transition",
                          active
                            ? "border-white/40 bg-[#F5F7FA] text-[#0E1318]"
                            : "border-white/[0.10] bg-[#20262E] text-white/75 hover:bg-[#2A313B] hover:text-white",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 显示区域 + 防挡字幕 */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-white/75">
                  <span>弹幕显示区域</span>
                  <button
                    type="button"
                    onClick={() =>
                      onPatchSettings({
                        preventSubtitleOverlap: !(settings.preventSubtitleOverlap ?? true),
                      })
                    }
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[11px] font-medium transition",
                      settings.preventSubtitleOverlap ?? true
                        ? "border-[#52B54B]/40 bg-[#52B54B]/18 text-[#7EE276]"
                        : "border-white/[0.10] bg-[#20262E] text-white/60 hover:text-white",
                    )}
                  >
                    防挡字幕：{(settings.preventSubtitleOverlap ?? true) ? "开" : "关"}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {DISPLAY_AREA_OPTIONS.map((opt) => {
                    const active = Math.abs((settings.displayArea ?? 1.0) - opt.value) < 0.05;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onPatchSettings({ displayArea: opt.value })}
                        className={cn(
                          "h-[30px] rounded-full border text-[11.5px] font-medium transition",
                          active
                            ? "border-white/40 bg-[#F5F7FA] text-[#0E1318]"
                            : "border-white/[0.10] bg-[#20262E] text-white/75 hover:bg-[#2A313B] hover:text-white",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 弹幕同步 (`±0.5s`) */}
              <div>
                <div className="mb-1.5 text-[12px] font-medium text-white/75">
                  弹幕同步（快捷键 Shift + [ / ]）
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => adjustDelay(-0.5)}
                    className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/85 hover:bg-[#2A313B] hover:text-white transition"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <div className="flex h-[34px] flex-1 items-center justify-between rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] font-medium text-[#F5F7FA] tabular-nums">
                    <span>
                      {settings.delaySeconds > 0
                        ? `+${settings.delaySeconds.toFixed(1)}`
                        : settings.delaySeconds.toFixed(1)}
                      s
                    </span>
                    {settings.delaySeconds !== 0 && (
                      <button
                        type="button"
                        onClick={() => onPatchSettings({ delaySeconds: 0 })}
                        className="text-[11px] text-white/55 hover:text-white"
                      >
                        重置
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => adjustDelay(0.5)}
                    className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#20262E] text-white/85 hover:bg-[#2A313B] hover:text-white transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* 弹幕缩放 */}
              <DanmakuRangeRow
                label="弹幕字号缩放"
                value={settings.scale}
                min={0.5}
                max={2.0}
                step={0.1}
                formatValue={(v) => `${v.toFixed(1)}x`}
                onChange={(scale) =>
                  onPatchSettings({ scale: Math.round(scale * 10) / 10 })
                }
              />

              {/* 弹幕速度 */}
              <DanmakuRangeRow
                label="弹幕滚动速度"
                value={settings.speed}
                min={0.5}
                max={2.5}
                step={0.1}
                formatValue={(v) => `${v.toFixed(1)}x`}
                onChange={(speed) =>
                  onPatchSettings({ speed: Math.round(speed * 10) / 10 })
                }
              />

              {/* 弹幕透明度 */}
              <DanmakuRangeRow
                label="弹幕透明度"
                value={settings.opacity}
                min={10}
                max={100}
                step={5}
                formatValue={(v) => `${v}%`}
                onChange={(opacity) => onPatchSettings({ opacity })}
              />

              {/* 滚动弹幕最大行数 */}
              <DanmakuRangeRow
                label="滚动弹幕最大行数"
                value={settings.rowsScroll}
                min={1}
                max={20}
                step={1}
                onChange={(rowsScroll) => onPatchSettings({ rowsScroll })}
              />

              {/* 顶部弹幕最大行数 */}
              <DanmakuRangeRow
                label="顶部弹幕最大行数"
                value={settings.rowsTop}
                min={0}
                max={15}
                step={1}
                onChange={(rowsTop) => onPatchSettings({ rowsTop })}
              />

              {/* 底部弹幕最大行数 */}
              <DanmakuRangeRow
                label="底部弹幕最大行数"
                value={settings.rowsBottom}
                min={0}
                max={15}
                step={1}
                onChange={(rowsBottom) => onPatchSettings({ rowsBottom })}
              />

              {/* 跟随倍速 */}
              <div className="flex items-center justify-between rounded-[12px] border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[12px]">
                <span className="text-white/80">弹幕速度同步播放倍速</span>
                <button
                  type="button"
                  onClick={() =>
                    onPatchSettings({
                      followPlaybackSpeed: !settings.followPlaybackSpeed,
                    })
                  }
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                    settings.followPlaybackSpeed
                      ? "border-[#52B54B]/40 bg-[#52B54B]/18 text-[#7EE276]"
                      : "border-white/[0.12] bg-[#20262E] text-white/60 hover:text-white",
                  )}
                >
                  {settings.followPlaybackSpeed ? "已开启" : "已关闭"}
                </button>
              </div>
            </div>

            {/* Footer: Left Preview Test Danmaku + Right Confirm `[ 确定 ]` */}
            <div className="flex items-center justify-between gap-2 pt-1.5">
              <button
                type="button"
                onClick={onInjectTestDanmaku}
                className="flex h-[34px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#20262E] px-3.5 text-[12px] font-medium text-[#F5F7FA] hover:bg-[#2A313B] active:scale-[0.98] transition"
              >
                <Send className="h-3.5 w-3.5 text-white/75" />
                <span>发送预览测试弹幕</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="h-[34px] w-[84px] rounded-full bg-[#F5F7FA] text-[13px] font-semibold text-[#0E1318] hover:bg-white active:scale-[0.98] transition"
              >
                确定
              </button>
            </div>
          </div>
        ) : page === 2 ? (
          <div className="space-y-4">
            {/* 按类型屏蔽 */}
            <div>
              <div className="mb-2 flex items-center justify-between text-[12px] font-medium text-white/75">
                <span className="flex items-center gap-1.5">
                  <ShieldBan className="h-3.5 w-3.5 text-white/70" />
                  <span>按类型屏蔽</span>
                </span>
                {(blockedCount > 0 || mergedCount > 0) && (
                  <span className="text-[11px] text-white/55 tabular-nums">
                    已屏蔽 {blockedCount} 条
                    {mergedCount > 0 ? ` · 已合并 ${mergedCount} 条` : ""}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: "blockScroll", label: "屏蔽滚动弹幕" },
                    { key: "blockTop", label: "屏蔽顶部弹幕" },
                    { key: "blockBottom", label: "屏蔽底部弹幕" },
                    { key: "blockColor", label: "屏蔽彩色弹幕" },
                  ] as const
                ).map((item) => {
                  const active = Boolean(settings[item.key]);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onPatchSettings({ [item.key]: !active })}
                      className={cn(
                        "flex h-[34px] items-center justify-between rounded-[11px] border px-3 text-[12px] font-medium transition",
                        active
                          ? "border-[#FF6B6B]/45 bg-[#FF6B6B]/16 text-[#FF9B9B]"
                          : "border-white/[0.10] bg-[#20262E] text-white/80 hover:bg-[#2A313B]",
                      )}
                    >
                      <span>{item.label}</span>
                      <span className="text-[11px] opacity-80">
                        {active ? "已屏蔽" : "显示"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 密度与智能合并 */}
            <div className="space-y-3 rounded-[12px] border border-white/[0.08] bg-white/[0.04] p-3">
              <DanmakuRangeRow
                label="同屏最大弹幕数（0 为不限）"
                value={settings.maxOnScreen ?? 0}
                min={0}
                max={200}
                step={10}
                formatValue={(v) => (v === 0 ? "不限" : `${v}条`)}
                onChange={(maxOnScreen) => onPatchSettings({ maxOnScreen })}
              />
              <div className="flex items-center justify-between text-[12px]">
                <div>
                  <div className="font-medium text-white/85">合并短时重复弹幕</div>
                  <div className="text-[11px] text-white/50">
                    2.5 秒内相同弹幕合并显示为「文本 ×N」
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onPatchSettings({
                      mergeDuplicates: !settings.mergeDuplicates,
                    })
                  }
                  className={cn(
                    "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                    settings.mergeDuplicates
                      ? "border-[#52B54B]/40 bg-[#52B54B]/18 text-[#7EE276]"
                      : "border-white/[0.12] bg-[#20262E] text-white/65 hover:text-white",
                  )}
                >
                  {settings.mergeDuplicates ? "已开启" : "已关闭"}
                </button>
              </div>
            </div>

            {/* 按关键词 / 正则屏蔽 */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-white/75">
                <span>关键词 / 正则屏蔽</span>
                {(settings.blockedKeywords?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => onPatchSettings({ blockedKeywords: [] })}
                    className="flex items-center gap-1 text-[11px] text-white/55 hover:text-[#FF9B9B] transition"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newRuleInput}
                  onChange={(e) => setNewRuleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddKeywordRule();
                  }}
                  placeholder="输入关键词，或 /正则/（如 /剧透|刷屏/）"
                  className="h-[34px] flex-1 rounded-full border border-white/[0.12] bg-[#20262E] px-3.5 text-[12px] text-[#F5F7FA] placeholder:text-white/40 outline-none focus:border-white/45 transition"
                />
                <button
                  type="button"
                  onClick={handleAddKeywordRule}
                  className="h-[34px] shrink-0 rounded-full border border-white/[0.12] bg-[#2A313B] px-3.5 text-[12px] font-medium text-[#F5F7FA] hover:bg-[#343D49] transition"
                >
                  添加
                </button>
              </div>

              <div className="mt-2.5 flex max-h-[104px] flex-wrap gap-1.5 overflow-y-auto rounded-[12px] border border-white/[0.08] bg-[#12161C]/70 p-2">
                {(settings.blockedKeywords?.length ?? 0) === 0 ? (
                  <div className="w-full py-3 text-center text-[11.5px] text-white/40">
                    暂无屏蔽词，添加后将实时过滤对应弹幕
                  </div>
                ) : (
                  (settings.blockedKeywords ?? []).map((rule) => (
                    <span
                      key={rule}
                      className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.08] px-2.5 py-1 text-[11.5px] text-white/90"
                    >
                      <span className="max-w-[200px] truncate">{rule}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveKeywordRule(rule)}
                        aria-label={`删除屏蔽词 ${rule}`}
                        className="text-white/55 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onClose}
                className="h-[34px] w-[84px] rounded-full bg-[#F5F7FA] text-[13px] font-semibold text-[#0E1318] hover:bg-white active:scale-[0.98] transition"
              >
                确定
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Active Match Badge */}
            <div className="rounded-[12px] border border-white/[0.08] bg-white/[0.05] px-3.5 py-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-semibold text-[#F5F7FA]">
                  {isAutoMatching ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-white/75" />
                  )}
                  <span className="truncate">
                    {isAutoMatching
                      ? "正在自动匹配弹幕源..."
                      : matchedInfo.count > 0
                        ? [matchedInfo.animeTitle, matchedInfo.episodeTitle]
                            .filter(Boolean)
                            .join(" · ") ||
                          matchedInfo.sourceLabel ||
                          "已加载弹幕"
                        : "暂未匹配到在线弹幕"}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-white/[0.10] px-2 py-0.5 text-[11px] font-medium text-white/85 tabular-nums">
                  共 {matchedInfo.count.toLocaleString()} 条
                </span>
              </div>
            </div>

            {/* Manual Multi-Source Keyword Search Row */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/45" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void runSearch(keyword);
                  }}
                  placeholder="输入片名搜索 B站番剧 / 视频 / 弹弹Play"
                  className="h-[36px] w-full rounded-full border border-white/[0.12] bg-[#20262E] pl-9 pr-3.5 text-[12.5px] text-[#F5F7FA] placeholder:text-white/40 outline-none focus:border-white/45 transition"
                />
              </div>
              <button
                type="button"
                disabled={searching}
                onClick={() => void runSearch(keyword)}
                className="flex h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#2A313B] px-4 text-[12.5px] font-medium text-[#F5F7FA] hover:bg-[#343D49] disabled:opacity-50 transition"
              >
                {searching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>搜索</span>
              </button>
            </div>

            {displayDiagnostic && (
              <div className="rounded-[10px] border border-[#F5B82E]/30 bg-[#F5B82E]/12 px-3 py-2 text-[11.5px] leading-relaxed text-[#F5C85C]">
                {displayDiagnostic}
              </div>
            )}

            {/* Candidate Episode List with Source Provider Badges */}
            <div className="max-h-[172px] space-y-0.5 overflow-y-auto rounded-[12px] border border-white/[0.08] bg-[#12161C]/70 p-1.5">
              {searching && candidates.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-7 text-[12px] text-white/60">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>正在检索 B站番剧与在线弹幕库...</span>
                </div>
              ) : candidates.length === 0 ? (
                <div className="py-7 text-center text-[12px] text-white/45">
                  输入片名并点击「搜索」获取 B站番剧 / 视频 / 弹弹Play 候选列表
                </div>
              ) : (
                candidates.map((cand) => {
                  const isLoading = loadingEpId === cand.episodeId;
                  const badge = renderProviderBadge(cand.provider);
                  return (
                    <div
                      key={`${cand.provider}-${cand.episodeId}`}
                      className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-[12px] text-white/85 hover:bg-white/[0.08] transition"
                    >
                      <button
                        type="button"
                        disabled={loadingEpId !== null}
                        onClick={() => void handleSelectCandidate(cand, false)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                              badge.className,
                            )}
                          >
                            {badge.label}
                          </span>
                          <span className="truncate font-medium text-[#F5F7FA]">
                            {cand.animeTitle}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-white/60">
                          {cand.episodeTitle}
                        </div>
                      </button>
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white" />
                      ) : (
                        <div className="flex shrink-0 items-center gap-1">
                          {matchedInfo.count > 0 && (
                            <button
                              type="button"
                              disabled={loadingEpId !== null}
                              onClick={() => void handleSelectCandidate(cand, true)}
                              title="与当前弹幕池按时间轴合并去重"
                              className="flex items-center gap-0.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-white/75 hover:bg-white/[0.14] hover:text-white transition"
                            >
                              <Layers className="h-2.5 w-2.5" />
                              <span>合并</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={loadingEpId !== null}
                            onClick={() => void handleSelectCandidate(cand, false)}
                            className="rounded-full bg-white/[0.10] px-2 py-0.5 text-[10.5px] text-white/85 hover:bg-white/[0.20] hover:text-white transition"
                          >
                            加载
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Action Row: Load Local XML + Test Preview + Confirm */}
            <div className="flex items-center justify-between gap-2 pt-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleImportLocalXml()}
                  className="flex h-[34px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#20262E] px-3 text-[12px] font-medium text-[#F5F7FA] hover:bg-[#2A313B] transition"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-white/75" />
                  <span>导入本地 XML</span>
                </button>

                <button
                  type="button"
                  onClick={onInjectTestDanmaku}
                  title="立即在当前画面发射 6 条测试弹幕"
                  className="flex h-[34px] items-center gap-1 rounded-full border border-white/[0.12] bg-[#20262E] px-3 text-[12px] font-medium text-[#F5F7FA] hover:bg-[#2A313B] transition"
                >
                  <Send className="h-3 w-3 text-white/75" />
                  <span>测试弹幕</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="h-[34px] w-[76px] rounded-full bg-[#F5F7FA] text-[13px] font-semibold text-[#0E1318] hover:bg-white active:scale-[0.98] transition"
              >
                确定
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
