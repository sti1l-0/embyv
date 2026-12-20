import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlignJustify,
  ArrowUpDown,
  Blend,
  Box,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  Home,
  Info,
  KeyRound,
  Keyboard,
  Layers,
  Loader2,
  MessageSquareText,
  Monitor,
  Moon,
  Palette,
  PanelBottom,
  PanelTop,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Subtitles,
  Trash2,
  Type,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { configApi, systemApi } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import { cn, formatBytes } from "@/lib/format";
import { isMobilePlatform } from "@/lib/platform";
import {
  DEFAULT_DANMAKU_SETTINGS,
  DEFAULT_SHORTCUT_SETTINGS,
  type Anime4kPreset,
  type AppLanguage,
  type AppPathsInfo,
  type AppThemeMode,
  type ChapterDisplayMode,
  type DetailTitleStyle,
  type EpisodeBackdropStyle,
  type HomeHeroSource,
  type HwdecMode,
  type LaunchPageMode,
  type MpvDetectionResult,
  type MpvDownloadProgressPayload,
  type NetworkProxyMode,
  type PortableStatus,
  type SettingsSectionKey,
  type ShortcutSettings,
  type SkipSegmentMode,
  type VideoOutputDriver,
  type VideoZoomMode,
} from "@/types";
import {
  ActionCapsuleButton,
  argbHexToCssRgba,
  CapsuleSelect,
  ColorSwatchCapsule,
  MonochromeSwitch,
  SettingsCard,
  SettingsRow,
  SettingsSlider,
} from "./SettingsControls";
import {
  formatShortcutDisplay,
  ShortcutRecorderButton,
} from "./ShortcutControls";

export interface SettingsPageProps {
  initialSection?: SettingsSectionKey;
}

interface SidebarNavItem {
  key: SettingsSectionKey;
  label: string;
  group: "通用" | "播放器" | "关于";
}

const SIDEBAR_ITEMS: SidebarNavItem[] = [
  { key: "general", label: "常规", group: "通用" },
  { key: "library", label: "媒体库", group: "通用" },
  { key: "network", label: "网络", group: "通用" },
  { key: "interaction", label: "默认与交互", group: "播放器" },
  { key: "playback", label: "播放配置", group: "播放器" },
  { key: "cache", label: "播放缓存", group: "播放器" },
  { key: "subtitle", label: "字幕样式", group: "播放器" },
  { key: "external_player", label: "mpv 内核与插件", group: "播放器" },
  { key: "danmaku", label: "弹幕", group: "播放器" },
  { key: "about", label: "Embyv", group: "关于" },
];

const SHADER_PRESET_OPTIONS: { value: Anime4kPreset; label: string }[] = [
  { value: "off", label: "关闭 (默认)" },
  { value: "hq_a", label: "高清还原 Mode A (HQ)" },
  { value: "hq_b", label: "柔和还原 Mode B (HQ)" },
  { value: "hq_c", label: "降噪超分 Mode C (HQ)" },
  { value: "hq_aa", label: "强力还原 Mode A+A (HQ)" },
  { value: "hq_bb", label: "强力柔和 Mode B+B (HQ)" },
  { value: "hq_ca", label: "降噪+还原 Mode C+A (HQ)" },
  { value: "fast_a", label: "快速还原 Mode A (Fast)" },
  { value: "fast_b", label: "快速柔和 Mode B (Fast)" },
  { value: "fast_c", label: "快速降噪 Mode C (Fast)" },
  { value: "fast_aa", label: "快速增强 Mode A+A (Fast)" },
  { value: "fast_bb", label: "快速柔化 Mode B+B (Fast)" },
  { value: "fast_ca", label: "快速降噪+还原 Mode C+A (Fast)" },
];

const AUDIO_SUB_LANG_OPTIONS = [
  { value: "default", label: "默认" },
  { value: "chi", label: "中文 (chi / zho)" },
  { value: "jpn", label: "日语 (jpn)" },
  { value: "eng", label: "英语 (eng)" },
  { value: "kor", label: "韩语 (kor)" },
  { value: "off", label: "关闭" },
];

const SUBTITLE_FONT_OPTIONS = [
  { value: "Microsoft YaHei UI", label: "Microsoft YaHei UI" },
  { value: "HarmonyOS Sans SC", label: "HarmonyOS Sans SC" },
  { value: "PingFang SC", label: "PingFang SC" },
  { value: "Source Han Sans SC", label: "Source Han Sans SC" },
  { value: "LXGW WenKai", label: "LXGW WenKai" },
  { value: "SimHei", label: "SimHei (黑体)" },
  { value: "Arial", label: "Arial" },
];

type PlayerShortcutKey = Exclude<
  keyof ShortcutSettings,
  "bossKey" | "bossKeyEnabled"
>;

const PLAYER_SHORTCUT_ROWS: {
  key: PlayerShortcutKey;
  label: string;
  description: string;
  suffixBadge?: string;
}[] = [
  {
    key: "playPause",
    label: "播放 / 暂停",
    description: "切换视频播放或暂停状态",
  },
  {
    key: "seekBackward",
    label: "快退",
    description: "按设定秒数向后跳转（Shift+← 固定快退 30 秒）",
  },
  {
    key: "seekForward",
    label: "快进",
    description: "按设定秒数向前跳转（Shift+→ 固定快进 30 秒）",
  },
  {
    key: "speedBoost",
    label: "长按倍速加速",
    description: "按住不放触发临时倍速播放，松开恢复原倍速（可与「快进」共用同一按键）",
    suffixBadge: "长按",
  },
  {
    key: "volumeUp",
    label: "音量增加",
    description: "每次增加 5% 播放器音量",
  },
  {
    key: "volumeDown",
    label: "音量减小",
    description: "每次降低 5% 播放器音量",
  },
  {
    key: "toggleFullscreen",
    label: "切换全屏",
    description: "在全屏模式与窗口模式之间切换",
  },
  {
    key: "toggleMute",
    label: "静音切换",
    description: "一键静音或恢复音频输出",
  },
  {
    key: "toggleDanmaku",
    label: "弹幕显示开关",
    description: "快速开启或隐藏实时弹幕层",
  },
  {
    key: "toggleStats",
    label: "统计信息浮层",
    description: "显示或隐藏左上角 mpv 内核诊断参数浮层",
  },
];

function normalizeSection(sec: SettingsSectionKey): SettingsSectionKey {
  return sec === "shortcuts" ? "interaction" : sec;
}

/**
 * Application Settings View (`39_settings_general.png` – `54_settings_about.png`)
 * Unified Built-in Custom OSD (`embedded_osd`) + `mpv.exe` kernel & `portable_config` plugins.
 */
export const SettingsPage: React.FC<SettingsPageProps> = ({
  initialSection = "general",
}) => {
  const { settings, updateSettings } = useAppStore();

  const [section, setSection] = useState<SettingsSectionKey>(() =>
    normalizeSection(initialSection),
  );
  const [mpvDetection, setMpvDetection] = useState<MpvDetectionResult | null>(
    null,
  );
  const [detectingMpv, setDetectingMpv] = useState(false);
  const [downloadingMpv, setDownloadingMpv] = useState(false);
  const [downloadProgress, setDownloadProgress] =
    useState<MpvDownloadProgressPayload | null>(null);
  const [portableStatus, setPortableStatus] = useState<PortableStatus | null>(
    null,
  );
  const [togglingPortable, setTogglingPortable] = useState(false);

  const [pathsInfo, setPathsInfo] = useState<AppPathsInfo | null>(null);
  const [mpvPathInput, setMpvPathInput] = useState(settings.player.mpvPath);
  const [proxyInput, setProxyInput] = useState(settings.network.proxyAddress);

  const [danmakuApiInput, setDanmakuApiInput] = useState(
    settings.danmaku.apiBaseUrl,
  );
  const [keywordModalOpen, setKeywordModalOpen] = useState(false);
  const [newKeywordRule, setNewKeywordRule] = useState("");
  const [dandanAppIdInput, setDandanAppIdInput] = useState(
    settings.danmaku.dandanAppId,
  );
  const [dandanAppSecretInput, setDandanAppSecretInput] = useState(
    settings.danmaku.dandanAppSecret,
  );
  const [showDandanSecret, setShowDandanSecret] = useState(false);

  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [shortcutConflictNotice, setShortcutConflictNotice] = useState<
    string | null
  >(null);

  useEffect(() => {
    setSection(normalizeSection(initialSection));
  }, [initialSection]);

  useEffect(() => {
    setMpvPathInput(settings.player.mpvPath);
  }, [settings.player.mpvPath]);

  useEffect(() => {
    setProxyInput(settings.network.proxyAddress);
  }, [settings.network.proxyAddress]);

  useEffect(() => {
    setDanmakuApiInput(settings.danmaku.apiBaseUrl);
    setDandanAppIdInput(settings.danmaku.dandanAppId);
    setDandanAppSecretInput(settings.danmaku.dandanAppSecret);
  }, [
    settings.danmaku.apiBaseUrl,
    settings.danmaku.dandanAppId,
    settings.danmaku.dandanAppSecret,
  ]);

  const showNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((cur) => (cur === msg ? null : cur));
    }, 2800);
  }, []);

  const showShortcutWarning = useCallback((msg: string) => {
    setShortcutConflictNotice(msg);
    window.setTimeout(() => {
      setShortcutConflictNotice((cur) => (cur === msg ? null : cur));
    }, 3400);
  }, []);

  const runDetectMpv = useCallback(async (customPath?: string) => {
    setDetectingMpv(true);
    try {
      const res = await configApi.detectMpv(customPath || undefined);
      setMpvDetection(res);
    } catch {
      // Safe fallback outside Tauri runtime
    } finally {
      setDetectingMpv(false);
    }
  }, []);

  const refreshPathsAndPortable = useCallback(async () => {
    try {
      const [paths, portable] = await Promise.all([
        configApi.getPaths(),
        configApi.getPortableStatus(),
      ]);
      setPathsInfo(paths);
      setPortableStatus(portable);
    } catch {
      void configApi.getPaths().then(setPathsInfo).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    void runDetectMpv(settings.player.mpvPath || undefined);
  }, [runDetectMpv, settings.player.mpvPath]);

  useEffect(() => {
    void refreshPathsAndPortable();
  }, [refreshPathsAndPortable]);

  // Subscribe to live `config://mpv-download-progress` events
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;

    void configApi
      .onMpvDownloadProgress((payload) => {
        if (disposed) return;
        setDownloadProgress(payload);
        if (payload.stage === "done" || payload.stage === "error") {
          setDownloadingMpv(false);
        } else {
          setDownloadingMpv(true);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (unlisten) {
        try {
          unlisten();
        } catch {
          // ignore cleanup
        }
      }
    };
  }, []);

  // Updaters per settings slice
  const patchGeneral = (patch: Partial<typeof settings.general>) => {
    void updateSettings({
      ...settings,
      general: { ...settings.general, ...patch },
    });
  };

  const patchLibrary = (patch: Partial<typeof settings.library>) => {
    void updateSettings({
      ...settings,
      library: { ...settings.library, ...patch },
    });
  };

  const patchNetwork = (patch: Partial<typeof settings.network>) => {
    void updateSettings({
      ...settings,
      network: { ...settings.network, ...patch },
    });
  };

  const patchPlayer = (patch: Partial<typeof settings.player>) => {
    void updateSettings({
      ...settings,
      player: { ...settings.player, ...patch },
    });
  };

  const patchSubtitle = (patch: Partial<typeof settings.subtitle>) => {
    void updateSettings({
      ...settings,
      subtitle: { ...settings.subtitle, ...patch },
    });
  };

  const patchDanmaku = (patch: Partial<typeof settings.danmaku>) => {
    void updateSettings({
      ...settings,
      danmaku: { ...settings.danmaku, ...patch },
    });
  };

  const handleUpdatePlayerShortcut = (
    targetKey: PlayerShortcutKey,
    newCombo: string,
  ) => {
    const nextShortcuts: ShortcutSettings = {
      ...settings.shortcuts,
      [targetKey]: newCombo,
    };

    for (const row of PLAYER_SHORTCUT_ROWS) {
      if (row.key === targetKey) continue;
      const isAllowedPair =
        (targetKey === "seekForward" && row.key === "speedBoost") ||
        (targetKey === "speedBoost" && row.key === "seekForward");
      if (isAllowedPair) continue;

      if (
        (settings.shortcuts[row.key] || "").toLowerCase() ===
        newCombo.toLowerCase()
      ) {
        nextShortcuts[row.key] = settings.shortcuts[targetKey];
        showShortcutWarning(
          `快捷键「${formatShortcutDisplay(newCombo)}」原绑定于「${row.label}」，已自动互换按键`,
        );
        break;
      }
    }

    void updateSettings({
      ...settings,
      shortcuts: nextShortcuts,
    });
  };

  const handleUpdateBossKey = async (
    nextBossKey: string,
    nextEnabled: boolean,
  ) => {
    await updateSettings({
      ...settings,
      shortcuts: {
        ...settings.shortcuts,
        bossKey: nextBossKey,
        bossKeyEnabled: nextEnabled,
      },
    });
    try {
      const ok = await systemApi.updateBossKey(nextBossKey, nextEnabled);
      if (nextEnabled && ok) {
        showNotice(`全局老板键已激活：${formatShortcutDisplay(nextBossKey)}`);
      } else if (!nextEnabled) {
        showNotice("全局老板键已关闭");
      } else {
        showShortcutWarning(
          `热键「${formatShortcutDisplay(nextBossKey)}」可能已被其他软件占用，请尝试更换组合键`,
        );
      }
    } catch (err: unknown) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "注册系统全局热键失败，请尝试其他 Ctrl/Alt 组合键";
      showShortcutWarning(msg);
    }
  };

  const handleResetShortcuts = async () => {
    await updateSettings({
      ...settings,
      shortcuts: DEFAULT_SHORTCUT_SETTINGS,
    });
    void systemApi
      .updateBossKey(
        DEFAULT_SHORTCUT_SETTINGS.bossKey,
        DEFAULT_SHORTCUT_SETTINGS.bossKeyEnabled,
      )
      .catch(() => undefined);
    showNotice("已恢复全部默认快捷键");
  };

  const handlePickMpvExecutable = async () => {
    try {
      const selected = await openFileDialog({
        multiple: false,
        directory: false,
        filters: [{ name: "mpv", extensions: ["exe", "com"] }],
      });
      if (typeof selected === "string" && selected.trim()) {
        const trimmed = selected.trim();
        setMpvPathInput(trimmed);
        await updateSettings({
          ...settings,
          player: { ...settings.player, mpvPath: trimmed },
        });
        await runDetectMpv(trimmed);
        showNotice("已保存 mpv.exe 路径并完成检测");
      }
    } catch {
      // ignore dialog cancellation
    }
  };

  const handleAutoDownloadMpv = async () => {
    if (downloadingMpv) return;
    setDownloadingMpv(true);
    setDownloadProgress({
      stage: "fetching_release",
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      message: "正在查询最新 Windows x64 mpv 发布版本...",
    });

    try {
      const result = await configApi.downloadMpv();
      setMpvDetection(result);
      if (result.resolvedPath) {
        setMpvPathInput(result.resolvedPath);
        const latestSettings = await configApi.getSettings().catch(() => null);
        if (latestSettings) {
          await updateSettings(latestSettings);
        } else {
          await updateSettings({
            ...settings,
            player: { ...settings.player, mpvPath: result.resolvedPath },
          });
        }
      }
      setDownloadProgress((prev) =>
        prev?.stage === "done"
          ? prev
          : {
              stage: "done",
              downloadedBytes: prev?.downloadedBytes ?? 0,
              totalBytes: prev?.totalBytes ?? null,
              percent: 100,
              message: `内置 mpv 安装就绪：${result.resolvedPath ?? "mpv.exe"}`,
              resolvedPath: result.resolvedPath,
            },
      );
      showNotice("内置 mpv 播放内核已自动下载并配置完成！");
    } catch (err: unknown) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "自动下载 mpv 失败，请检查网络连接或手动选择本地 mpv.exe";
      setDownloadProgress({
        stage: "error",
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        message: msg,
      });
      showNotice("自动下载 mpv 失败");
    } finally {
      setDownloadingMpv(false);
    }
  };

  const handleTogglePortableMode = async (enabled: boolean) => {
    if (togglingPortable) return;
    setTogglingPortable(true);
    try {
      const nextPortable = await configApi.setPortableMode(enabled);
      setPortableStatus(nextPortable);
      const nextPaths = await configApi.getPaths();
      setPathsInfo(nextPaths);
      showNotice(
        nextPortable.isPortableMode
          ? "已开启便携绿色模式 (portable.mode)，数据目录已切换至 ./data"
          : "已切换回系统标准目录模式 (AppData)",
      );
    } catch (err: unknown) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "切换便携模式失败，请确认程序所在目录具有写入权限";
      showNotice(msg);
    } finally {
      setTogglingPortable(false);
    }
  };

  const handleOpenDataRootDir = async () => {
    const dir = portableStatus?.dataRootDir || pathsInfo?.appDataDir;
    if (!dir) return;
    try {
      await openPath(dir);
      showNotice(`已打开数据目录：${dir}`);
    } catch {
      showNotice("当前非桌面宿主环境，请在 Tauri 客户端中使用打开目录功能");
    }
  };

  const handleSaveManualMpvPath = async () => {
    const trimmed = mpvPathInput.trim();
    await updateSettings({
      ...settings,
      player: { ...settings.player, mpvPath: trimmed },
    });
    await runDetectMpv(trimmed || undefined);
    showNotice(trimmed ? "已更新自定义 mpv 路径" : "已恢复自动探测系统 mpv 路径");
  };

  const handleOpenPortableConfig = async () => {
    try {
      const openedDir = await configApi.openPortableConfig();
      showNotice(`已在资源管理器打开：${openedDir}`);
    } catch {
      showNotice("当前非桌面宿主环境，请在 Tauri 客户端中使用打开目录功能");
    }
  };

  const handleSaveDandanCredentials = () => {
    const nextUrl =
      danmakuApiInput.trim() || DEFAULT_DANMAKU_SETTINGS.apiBaseUrl;
    setDanmakuApiInput(nextUrl);
    patchDanmaku({
      apiBaseUrl: nextUrl,
      dandanAppId: dandanAppIdInput.trim(),
      dandanAppSecret: dandanAppSecretInput.trim(),
    });
    showNotice("已保存弹幕接口与鉴权设置");
  };

  const handleResetAllSettings = async () => {
    try {
      const defaults = await configApi.resetSettings();
      await updateSettings(defaults);
      showNotice("已恢复全部默认设置");
    } catch {
      showNotice("恢复默认设置失败");
    }
  };

  const handleOpenExternalUrl = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const currentTitle =
    SIDEBAR_ITEMS.find((item) => item.key === section)?.label ?? "设置";

  const portableDir = pathsInfo?.portableConfigDir || ".\\portable_config";
  const sep = portableDir.includes("/") ? "/" : "\\";

  // Live preview computed styles for `字幕样式` (`51`)
  const primaryRgba = argbHexToCssRgba(settings.subtitle.primaryColor).cssColor;
  const outlineRgba = argbHexToCssRgba(settings.subtitle.outlineColor).cssColor;
  const shadowRgba = argbHexToCssRgba(settings.subtitle.shadowColor).cssColor;

  const downloadPct =
    downloadProgress?.percent !== undefined && downloadProgress.percent !== null
      ? Math.min(100, Math.max(0, downloadProgress.percent))
      : downloadProgress?.totalBytes && downloadProgress.totalBytes > 0
        ? Math.min(
            100,
            Math.max(
              0,
              (downloadProgress.downloadedBytes / downloadProgress.totalBytes) *
                100,
            ),
          )
        : null;

  const isMobile = isMobilePlatform();
  const visibleSidebarItems = isMobile
    ? SIDEBAR_ITEMS.filter(
        (item) => item.key !== "external_player" && item.key !== "cache",
      )
    : SIDEBAR_ITEMS;

  return (
    <div className="grid h-full w-full grid-cols-[220px_minmax(0,1fr)] overflow-hidden bg-[#0B1118] text-[#F5F7FA] select-none">
      {/* Fixed 220px Left Navigation Sidebar (`DESIGN_SPEC_MVP.md` §2.6 + `53_settings_danmaku.png`) */}
      <aside className="w-[220px] overflow-y-auto px-[18px] pt-[calc(4.5rem+env(safe-area-inset-top))] pb-6">
        {(["通用", "播放器", "关于"] as const).map((group) => (
          <div key={group} className="mb-2">
            <div className="px-4 pt-3.5 pb-1.5 text-[11.5px] font-medium text-white/42">
              {group}
            </div>
            <div className="space-y-1">
              {visibleSidebarItems.filter((item) => item.group === group).map(
                (item) => {
                  const active = section === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSection(item.key)}
                      className={cn(
                        "flex h-[38px] w-[184px] cursor-pointer items-center gap-2 rounded-full border px-[18px] text-left text-[13.5px] transition",
                        active
                          ? "border-white/[0.14] bg-[#363D46] font-medium text-white"
                          : "border-transparent text-white/[0.82] hover:bg-white/[0.05] hover:text-white",
                      )}
                    >
                      {item.key === "about" && (
                        <img
                          src="/embyv-icon.png"
                          alt="Embyv"
                          className="h-4 w-4 shrink-0 rounded-[4px] object-cover"
                        />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                },
              )}
            </div>
          </div>
        ))}
      </aside>

      {/* Right Content Column */}
      <main className="overflow-y-auto pt-[calc(4.5rem+env(safe-area-inset-top))] pr-9 pb-12 pl-6">
        <div className="max-w-[960px]">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h1 className="text-[22px] font-bold leading-[1.3] text-[#F5F7FA]">
              {section === "about" ? "Embyv" : currentTitle}
            </h1>
            {statusNotice && (
              <div className="rounded-full border border-white/[0.14] bg-[#20262E] px-3.5 py-1 text-[12px] font-medium text-[#F5F7FA] shadow-md">
                {statusNotice}
              </div>
            )}
          </div>

          {/* ================= 1. 常规 (`39_settings_general.png`) ================= */}
          {section === "general" && (
            <>
              <SettingsCard>
                <SettingsRow
                  icon={<Globe className="h-[18px] w-[18px]" />}
                  title="语言"
                  description="设置客户端界面显示语言"
                >
                  <CapsuleSelect<AppLanguage>
                    value={settings.general.language}
                    onChange={(language) => patchGeneral({ language })}
                    options={[
                      { value: "auto", label: "Auto" },
                      { value: "zh-CN", label: "简体中文" },
                      { value: "zh-TW", label: "繁體中文" },
                      { value: "en-US", label: "English" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Moon className="h-[18px] w-[18px]" />}
                  title="主题模式"
                  description="切换深色、明亮或跟随系统外观主题"
                >
                  <CapsuleSelect<AppThemeMode>
                    value={settings.general.themeMode}
                    onChange={(themeMode) => patchGeneral({ themeMode })}
                    options={[
                      { value: "dark", label: "深色" },
                      { value: "light", label: "明亮" },
                      { value: "system", label: "跟随系统" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Home className="h-[18px] w-[18px]" />}
                  title="App启动时打开"
                  description="启动客户端后默认进入的视图"
                >
                  <CapsuleSelect<LaunchPageMode>
                    value={settings.general.launchPage}
                    onChange={(launchPage) => patchGeneral({ launchPage })}
                    options={[
                      { value: "home", label: "首页" },
                      { value: "last", label: "上次浏览库" },
                    ]}
                  />
                </SettingsRow>
              </SettingsCard>

              <SettingsCard>
                {!isMobile && (
                  <SettingsRow
                    icon={<Monitor className="h-[18px] w-[18px]" />}
                    title="关闭时最小化到托盘"
                    description="关闭主界面时将程序最小化到系统托盘（左键托盘图标恢复主界面，右键托盘菜单可控制播放或彻底退出）"
                  >
                    <MonochromeSwitch
                      checked={settings.general.minimizeToTray}
                      onChange={(minimizeToTray) => {
                        patchGeneral({ minimizeToTray });
                        showNotice(
                          minimizeToTray
                            ? "已开启：关闭窗口时将最小化驻留至系统托盘"
                            : "已关闭：点击关闭按钮将直接退出程序",
                        );
                      }}
                      ariaLabel="关闭时最小化到托盘"
                    />
                  </SettingsRow>
                )}

                <SettingsRow
                  icon={<RotateCcw className="h-[18px] w-[18px]" />}
                  title="恢复默认设置"
                  description="将界面、网络、播放、弹幕与快捷键参数还原为初始默认值（保留已登录的 Emby 服务器）"
                >
                  <ActionCapsuleButton
                    onClick={() => void handleResetAllSettings()}
                  >
                    恢复默认
                  </ActionCapsuleButton>
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* ================= 2. 媒体库 (`43_settings_library.png`) ================= */}
          {section === "library" && (
            <>
              <SettingsCard>
                <SettingsRow
                  title="首页海报墙数据源"
                  description="控制首页顶部沉浸式轮播海报墙的内容来源，或关闭海报墙"
                >
                  <CapsuleSelect<HomeHeroSource>
                    value={settings.library.homeHeroSource ?? "mixed"}
                    onChange={(homeHeroSource) =>
                      patchLibrary({ homeHeroSource })
                    }
                    options={[
                      { value: "mixed", label: "智能混排" },
                      { value: "latest", label: "最近入库" },
                      { value: "topRated", label: "高分精选" },
                      { value: "random", label: "随机推荐" },
                      { value: "favorites", label: "我的收藏" },
                      { value: "off", label: "关闭" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  title="隐藏媒体库"
                  description="开启后首页将不再显示顶部媒体库入口行"
                >
                  <MonochromeSwitch
                    checked={settings.library.hideLibrarySection}
                    onChange={(hideLibrarySection) =>
                      patchLibrary({ hideLibrarySection })
                    }
                    ariaLabel="隐藏媒体库"
                  />
                </SettingsRow>

                <SettingsRow
                  title="隐藏继续观看"
                  description="开启后首页不再显示继续观看横向列表"
                >
                  <MonochromeSwitch
                    checked={settings.library.hideContinueWatching}
                    onChange={(hideContinueWatching) =>
                      patchLibrary({ hideContinueWatching })
                    }
                    ariaLabel="隐藏继续观看"
                  />
                </SettingsRow>
              </SettingsCard>

              <SettingsCard>
                <SettingsRow
                  title="详情页标题样式"
                  description="设置媒体详情页中片名和 ClearLogo 的显示方式"
                >
                  <CapsuleSelect<DetailTitleStyle>
                    value={settings.library.detailTitleStyle}
                    onChange={(detailTitleStyle) =>
                      patchLibrary({ detailTitleStyle })
                    }
                    options={[
                      { value: "logoOnly", label: "仅 Logo" },
                      { value: "logoAndText", label: "Logo + 文字" },
                      { value: "textOnly", label: "仅文字" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  title="单集详情页背景图"
                  description="设置优先显示整剧剧照或当前集缩略图"
                >
                  <CapsuleSelect<EpisodeBackdropStyle>
                    value={settings.library.episodeBackdrop}
                    onChange={(episodeBackdrop) =>
                      patchLibrary({ episodeBackdrop })
                    }
                    options={[
                      { value: "seriesFirst", label: "优先整剧" },
                      { value: "episodeFirst", label: "优先当前集" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  title="进度条与详情页章节"
                  description="控制播放器时间轴上的章节刻度点显示方式"
                >
                  <CapsuleSelect<ChapterDisplayMode>
                    value={settings.library.showChapters}
                    onChange={(showChapters) => patchLibrary({ showChapters })}
                    options={[
                      { value: "always", label: "总是显示" },
                      { value: "hover", label: "悬浮显示" },
                      { value: "hidden", label: "隐藏" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  title="已记忆的媒体音轨/字幕偏好"
                  description={`当前已缓存 ${Object.keys(settings.library.itemPreferences ?? {}).length} 部影片的版本与轨道选择`}
                >
                  <ActionCapsuleButton
                    onClick={() => {
                      patchLibrary({ itemPreferences: {} });
                      showNotice("已清空单影片轨道记忆");
                    }}
                  >
                    清空记忆
                  </ActionCapsuleButton>
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* ================= 3. 网络 (`46_settings_network.png`) ================= */}
          {section === "network" && (
            <SettingsCard>
              <SettingsRow
                icon={<ShieldAlert className="h-[18px] w-[18px]" />}
                title="忽略 SSL 证书校验"
                description="允许连接使用自签名 HTTPS 证书的家庭 NAS / 局域网 Emby 服务器（即时作用于请求与 mpv 流）"
              >
                <MonochromeSwitch
                  checked={settings.network.ignoreSsl}
                  onChange={(ignoreSsl) => patchNetwork({ ignoreSsl })}
                  ariaLabel="忽略 SSL 证书校验"
                />
              </SettingsRow>

              <SettingsRow
                icon={<Globe className="h-[18px] w-[18px]" />}
                title="网络代理"
                description="配置 Emby API 请求、在线弹幕检索与 mpv 流媒体播放使用的代理模式"
              >
                <CapsuleSelect<NetworkProxyMode>
                  value={settings.network.proxyMode}
                  onChange={(proxyMode) => {
                    const nextAddress =
                      proxyMode === "direct"
                        ? "DIRECT"
                        : proxyMode === "manual" &&
                            (settings.network.proxyAddress === "DIRECT" ||
                              !settings.network.proxyAddress)
                          ? "http://127.0.0.1:7890"
                          : settings.network.proxyAddress;
                    setProxyInput(nextAddress);
                    patchNetwork({ proxyMode, proxyAddress: nextAddress });
                  }}
                  options={[
                    { value: "system", label: "跟随系统" },
                    { value: "direct", label: "直连 (不走代理)" },
                    { value: "manual", label: "手动配置 HTTP 代理" },
                  ]}
                />
              </SettingsRow>

              <SettingsRow
                title="HTTP 代理地址"
                description={
                  settings.network.proxyMode === "manual"
                    ? "输入完整代理地址（例：http://127.0.0.1:7890），回车或点击保存生效"
                    : `当前生效：${settings.network.proxyMode === "system" ? "跟随系统代理" : "DIRECT"}`
                }
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={proxyInput}
                    disabled={settings.network.proxyMode !== "manual"}
                    placeholder="http://127.0.0.1:7890"
                    onChange={(e) => setProxyInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        patchNetwork({
                          proxyAddress: proxyInput.trim() || "DIRECT",
                        });
                        showNotice("已保存 HTTP 代理地址");
                      }
                    }}
                    className={cn(
                      "h-[36px] w-[220px] rounded-full border border-white/[0.12] bg-[#20262E] px-4 text-[13px] text-[#F5F7FA] outline-none focus:border-white/45 transition",
                      settings.network.proxyMode !== "manual" && "opacity-55",
                    )}
                  />
                  {settings.network.proxyMode === "manual" && (
                    <ActionCapsuleButton
                      onClick={() => {
                        patchNetwork({
                          proxyAddress: proxyInput.trim() || "DIRECT",
                        });
                        showNotice("已保存 HTTP 代理地址");
                      }}
                    >
                      保存
                    </ActionCapsuleButton>
                  )}
                </div>
              </SettingsRow>
            </SettingsCard>
          )}

          {/* ================= 4. 默认与交互 + 全局老板键 + 快捷键自定义 (`47_settings_interaction.png`) ================= */}
          {section === "interaction" && (
            <>
              <SettingsCard>
                <SettingsRow
                  title="快进时间"
                  description={
                    isMobile
                      ? "双击屏幕右侧或点击快进按钮时的单次快进秒数"
                      : "按下快进快捷键时的单次快进秒数"
                  }
                >
                  <SettingsSlider
                    value={settings.player.seekForwardSeconds}
                    min={5}
                    max={60}
                    step={5}
                    formatValue={(v) => `${v}s`}
                    onChange={(seekForwardSeconds) =>
                      patchPlayer({ seekForwardSeconds })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  title="快退时间"
                  description={
                    isMobile
                      ? "双击屏幕左侧或点击快退按钮时的单次快退秒数"
                      : "按下快退快捷键时的单次快退秒数"
                  }
                >
                  <SettingsSlider
                    value={settings.player.seekBackwardSeconds}
                    min={5}
                    max={60}
                    step={5}
                    formatValue={(v) => `${v}s`}
                    onChange={(seekBackwardSeconds) =>
                      patchPlayer({ seekBackwardSeconds })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  title="倍速播放速率"
                  description={
                    isMobile
                      ? "长按播放画面时的临时加速倍速速率（移动端最高支持 2.0x 流畅播放）"
                      : "长按倍速键时的临时加速倍速速率"
                  }
                >
                  <SettingsSlider
                    value={
                      isMobile
                        ? Math.min(2.0, settings.player.longPressSpeed)
                        : settings.player.longPressSpeed
                    }
                    min={1.5}
                    max={isMobile ? 2.0 : 4.0}
                    step={0.5}
                    formatValue={(v) => `${v.toFixed(1)}x`}
                    onChange={(longPressSpeed) =>
                      patchPlayer({ longPressSpeed })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  title="剧集加载数量"
                  description={
                    isMobile
                      ? "播放剧集时自动加入播放队列的后续集数，支持控制条上一集/下一集或播完自动连播并逐集回传 Emby 进度"
                      : "播放剧集时自动向 mpv 队列预挂载后续集数，支持控制条 ⏮ / ⏭ 或 < / > 键无缝切集并逐集回传 Emby 进度"
                  }
                >
                  <SettingsSlider
                    value={settings.player.seriesLoadCount}
                    min={1}
                    max={20}
                    step={1}
                    onChange={(seriesLoadCount) =>
                      patchPlayer({ seriesLoadCount })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  title="标记为已观看进度阈值"
                  description="播放达到该百分比后自动向 Emby 标记本片/本集已看完"
                >
                  <SettingsSlider
                    value={settings.player.watchedThresholdPercent}
                    min={50}
                    max={95}
                    step={5}
                    formatValue={(v) => `${v}%`}
                    onChange={(watchedThresholdPercent) =>
                      patchPlayer({ watchedThresholdPercent })
                    }
                  />
                </SettingsRow>
              </SettingsCard>

              {/* Card: Skip Intro / Outro / Recap */}
              <SettingsCard>
                <SettingsRow
                  icon={<SkipForward className="h-[18px] w-[18px]" />}
                  title="跳过片头与前情提要"
                  description="进入片头或前情提要区间时的交互方式（提示模式下可点击右下角悬浮按钮或按 S 键一键跳过）"
                >
                  <CapsuleSelect<SkipSegmentMode>
                    value={settings.player.skipIntroMode ?? "prompt"}
                    onChange={(skipIntroMode) => patchPlayer({ skipIntroMode })}
                    options={[
                      { value: "prompt", label: "弹窗提示跳过" },
                      { value: "auto", label: "自动跳过" },
                      { value: "off", label: "关闭" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  title="跳过片尾与演职员表"
                  description="进入片尾区间时提示跳过（若有下集预挂载则直接切至下一集；若有片尾彩蛋/预告则跳至片尾结束处）"
                >
                  <CapsuleSelect<SkipSegmentMode>
                    value={settings.player.skipOutroMode ?? "prompt"}
                    onChange={(skipOutroMode) => patchPlayer({ skipOutroMode })}
                    options={[
                      { value: "prompt", label: "弹窗提示跳过" },
                      { value: "auto", label: "自动跳过" },
                      { value: "off", label: "关闭" },
                    ]}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Globe className="h-[18px] w-[18px]" />}
                  title="公开数据库辅助匹配 (IntroDB / AniSkip)"
                  description="当 Emby 服务器或视频内置章节未提供片头/片尾标记时，自动按 IMDb / TMDB 匹配社区时间轴数据库"
                >
                  <MonochromeSwitch
                    checked={settings.player.skipUseOnlineDb ?? true}
                    onChange={(skipUseOnlineDb) =>
                      patchPlayer({ skipUseOnlineDb })
                    }
                    ariaLabel="公开数据库辅助匹配"
                  />
                </SettingsRow>
              </SettingsCard>

              {/* Card A: Global Win32 Boss Key (`老板键`) — Desktop only */}
              {!isMobile && (
                <SettingsCard>
                  <SettingsRow
                    icon={<EyeOff className="h-[18px] w-[18px]" />}
                    title="启用全局老板键 (Boss Key)"
                    description="在任意界面或后台按下全局热键，立即暂停 mpv 播放并隐藏主窗口与播放器窗口；再次按下即可一键恢复原窗口状态"
                  >
                    <MonochromeSwitch
                      checked={settings.shortcuts.bossKeyEnabled}
                      onChange={(enabled) =>
                        void handleUpdateBossKey(
                          settings.shortcuts.bossKey,
                          enabled,
                        )
                      }
                      ariaLabel="启用全局老板键"
                    />
                  </SettingsRow>

                  <SettingsRow
                    title="老板键全局快捷键"
                    description="建议使用含 Ctrl / Alt 的组合键（如 Ctrl+Alt+H 或 Alt+Q），避免与日常打字冲突"
                  >
                    <ShortcutRecorderButton
                      value={settings.shortcuts.bossKey}
                      requireModifier
                      forBossKey
                      onValidationWarning={showShortcutWarning}
                      onChange={(nextCombo) =>
                        void handleUpdateBossKey(
                          nextCombo,
                          settings.shortcuts.bossKeyEnabled,
                        )
                      }
                    />
                  </SettingsRow>
                </SettingsCard>
              )}

              {!isMobile && shortcutConflictNotice && (
                <div className="mb-4 flex items-center gap-2 rounded-[12px] border border-[#F5B82E]/35 bg-[#F5B82E]/12 px-4 py-2.5 text-[12.5px] text-[#F5B82E]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{shortcutConflictNotice}</span>
                </div>
              )}

              {/* Card B: Remappable Player Keyboard Shortcuts — Desktop only */}
              {!isMobile && (
                <SettingsCard>
                  <SettingsRow
                    icon={<Keyboard className="h-[18px] w-[18px]" />}
                    title="播放器快捷键自定义"
                    description="点击任意按键胶囊进入录制状态，按下目标键位即可实时绑定（Esc 取消录制）"
                  >
                    <ActionCapsuleButton
                      onClick={() => void handleResetShortcuts()}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>恢复默认快捷键</span>
                    </ActionCapsuleButton>
                  </SettingsRow>

                  {PLAYER_SHORTCUT_ROWS.map((row) => (
                    <SettingsRow
                      key={row.key}
                      title={row.label}
                      description={row.description}
                    >
                      <ShortcutRecorderButton
                        value={settings.shortcuts[row.key]}
                        suffixBadge={row.suffixBadge}
                        onValidationWarning={showShortcutWarning}
                        onChange={(nextCombo) =>
                          handleUpdatePlayerShortcut(row.key, nextCombo)
                        }
                      />
                    </SettingsRow>
                  ))}
                </SettingsCard>
              )}
            </>
          )}

          {/* ================= 5. 播放配置 (`48_settings_playback.png`) ================= */}
          {section === "playback" && (
            <>
              <SettingsCard>
                {!isMobile && (
                  <>
                    <SettingsRow
                      icon={<Cpu className="h-[18px] w-[18px]" />}
                      title="硬件解码方式 (hwdec)"
                      description="设置 mpv 视频硬解管线（推荐 auto-safe 或 d3d11va）"
                    >
                      <CapsuleSelect<HwdecMode>
                        value={settings.player.hwdec}
                        onChange={(hwdec) => patchPlayer({ hwdec })}
                        options={[
                          { value: "auto-safe", label: "auto-safe (推荐)" },
                          { value: "auto", label: "auto" },
                          { value: "d3d11va", label: "d3d11va (Windows 硬解)" },
                          { value: "nvdec", label: "nvdec (NVIDIA)" },
                          { value: "no", label: "no (软解)" },
                        ]}
                      />
                    </SettingsRow>

                    <SettingsRow
                      icon={<Layers className="h-[18px] w-[18px]" />}
                      title="视频输出驱动 (vo)"
                      description="修改 mpv 视频渲染后端（Anime4K 着色器需使用 gpu-next 或 gpu）"
                    >
                      <CapsuleSelect<VideoOutputDriver>
                        value={settings.player.videoOutput}
                        onChange={(videoOutput) => patchPlayer({ videoOutput })}
                        options={[
                          { value: "gpu-next", label: "gpu-next (推荐)" },
                          { value: "gpu", label: "gpu" },
                          { value: "direct3d", label: "d3d11 (direct3d)" },
                        ]}
                      />
                    </SettingsRow>

                    <SettingsRow
                      title="D3D11 渲染 GPU"
                      description="指定 D3D11 视频渲染使用的显卡适配器名称"
                    >
                      <CapsuleSelect<string>
                        value={settings.player.d3d11Gpu}
                        onChange={(d3d11Gpu) => patchPlayer({ d3d11Gpu })}
                        options={[
                          { value: "auto", label: "自动" },
                          { value: "discrete", label: "优先独立显卡" },
                          { value: "integrated", label: "优先核芯显卡" },
                        ]}
                      />
                    </SettingsRow>
                  </>
                )}

                <SettingsRow
                  title="默认画面缩放模式"
                  description="启动播放时的初始画面比例裁剪方式"
                >
                  <CapsuleSelect<VideoZoomMode>
                    value={settings.player.defaultZoomMode}
                    onChange={(defaultZoomMode) =>
                      patchPlayer({ defaultZoomMode })
                    }
                    options={[
                      { value: "fit", label: "适应屏幕" },
                      { value: "stretch", label: "拉伸" },
                      { value: "crop", label: "裁剪" },
                    ]}
                  />
                </SettingsRow>

                {!isMobile && (
                  <SettingsRow
                    icon={<Sparkles className="h-[18px] w-[18px]" />}
                    title="默认画面增强 (Anime4K)"
                    description="启动播放时自动挂载内置 Anime4K GLSL 实时超分与线条还原着色器"
                  >
                    <CapsuleSelect<Anime4kPreset>
                      value={settings.player.defaultShaderPreset}
                      widthClass="w-[232px]"
                      onChange={(defaultShaderPreset) => {
                        patchPlayer({ defaultShaderPreset });
                        const picked = SHADER_PRESET_OPTIONS.find(
                          (o) => o.value === defaultShaderPreset,
                        )?.label;
                        showNotice(
                          defaultShaderPreset === "off"
                            ? "已关闭默认 Anime4K 画面增强"
                            : `已设为默认：${picked ?? defaultShaderPreset}`,
                        );
                      }}
                      options={SHADER_PRESET_OPTIONS}
                    />
                  </SettingsRow>
                )}
              </SettingsCard>

              <SettingsCard>
                {!isMobile && (
                  <>
                    <SettingsRow
                      title="播放时默认全屏"
                      description="开启后点击播放将以全屏状态启动内置播放器窗口"
                    >
                      <MonochromeSwitch
                        checked={settings.player.alwaysFullscreen}
                        onChange={(alwaysFullscreen) =>
                          patchPlayer({ alwaysFullscreen })
                        }
                        ariaLabel="播放时默认全屏"
                      />
                    </SettingsRow>

                    <SettingsRow
                      title="播放时隐藏主界面"
                      description="开启后启动播放器时自动最小化/隐藏主媒体库窗口，退出播放后自动恢复"
                    >
                      <MonochromeSwitch
                        checked={settings.player.hideMainOnPlay}
                        onChange={(hideMainOnPlay) =>
                          patchPlayer({ hideMainOnPlay })
                        }
                        ariaLabel="播放时隐藏主界面"
                      />
                    </SettingsRow>

                    <SettingsRow
                      icon={<Volume2 className="h-[18px] w-[18px]" />}
                      title="最大音量上限（软件增益）"
                      description="允许播放器音量突破 100% 上限（mpv volume-max），用于放大偏小片源音量；设为 100% 即关闭额外放大"
                    >
                      <SettingsSlider
                        value={settings.player.volumeMax ?? 150}
                        min={100}
                        max={200}
                        step={10}
                        formatValue={(v) => `${v}%`}
                        onChange={(volumeMax) => patchPlayer({ volumeMax })}
                      />
                    </SettingsRow>
                  </>
                )}

                <SettingsRow
                  title="首选音频语言"
                  description="多音轨片源优先自动选中的音频语言"
                >
                  <CapsuleSelect<string>
                    value={settings.player.preferredAudioLang}
                    onChange={(preferredAudioLang) =>
                      patchPlayer({ preferredAudioLang })
                    }
                    options={AUDIO_SUB_LANG_OPTIONS}
                  />
                </SettingsRow>

                <SettingsRow
                  title="首选字幕语言"
                  description="多字幕片源优先自动选中的主字幕语言"
                >
                  <CapsuleSelect<string>
                    value={settings.player.preferredSubLang}
                    onChange={(preferredSubLang) =>
                      patchPlayer({ preferredSubLang })
                    }
                    options={AUDIO_SUB_LANG_OPTIONS}
                  />
                </SettingsRow>

                <SettingsRow
                  title="次字幕开关"
                  description="启用双语次字幕轨道支持"
                >
                  <MonochromeSwitch
                    checked={settings.player.secondarySubEnabled}
                    onChange={(secondarySubEnabled) =>
                      patchPlayer({ secondarySubEnabled })
                    }
                    ariaLabel="次字幕开关"
                  />
                </SettingsRow>

                <SettingsRow
                  title="首选次字幕语言"
                  description="开启次字幕时默认匹配的语言"
                >
                  <CapsuleSelect<string>
                    value={settings.player.preferredSecondarySubLang}
                    onChange={(preferredSecondarySubLang) =>
                      patchPlayer({ preferredSecondarySubLang })
                    }
                    options={AUDIO_SUB_LANG_OPTIONS}
                  />
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* ================= 6. 播放缓存 (`50_settings_cache.png`) ================= */}
          {section === "cache" && (
            <SettingsCard>
              <SettingsRow
                icon={<Database className="h-[18px] w-[18px]" />}
                title="预加载下一集"
                description="剧集播放时提前解析后续集流地址并追加至播放队列，实现无缝连播"
              >
                <MonochromeSwitch
                  checked={settings.player.preloadNextEpisode}
                  onChange={(preloadNextEpisode) =>
                    patchPlayer({ preloadNextEpisode })
                  }
                  ariaLabel="预加载下一集"
                />
              </SettingsRow>

              <SettingsRow
                title="最大缓存大小 (MB)"
                description="传递给 mpv --demuxer-max-bytes 的内存缓冲上限"
              >
                <SettingsSlider
                  value={settings.player.maxCacheMb}
                  min={64}
                  max={2048}
                  step={32}
                  formatValue={(v) => `${v}`}
                  onChange={(maxCacheMb) => patchPlayer({ maxCacheMb })}
                />
              </SettingsRow>

              <SettingsRow
                title="最大缓存时长 (秒)"
                description="传递给 mpv --cache-secs 的前向缓冲秒数上限"
              >
                <SettingsSlider
                  value={settings.player.maxCacheSeconds}
                  min={30}
                  max={1200}
                  step={30}
                  formatValue={(v) => `${v}`}
                  onChange={(maxCacheSeconds) =>
                    patchPlayer({ maxCacheSeconds })
                  }
                />
              </SettingsRow>

              <SettingsRow
                icon={<HardDrive className="h-[18px] w-[18px]" />}
                title="应用缓存目录"
                description={pathsInfo?.cacheDir || "正在读取本地缓存目录..."}
              />
            </SettingsCard>
          )}

          {/* ================= 7. 字幕样式 (`51_settings_subtitle_style.png`) ================= */}
          {section === "subtitle" && (
            <>
              {/* Live Preview Box */}
              <div className="mb-4 flex h-[96px] flex-col items-center justify-center rounded-[16px] border border-white/[0.08] bg-gradient-to-b from-[#1A212B] to-[#0E1319] px-6">
                <div
                  style={{
                    fontFamily: settings.subtitle.fontFamily,
                    fontSize: `${Math.max(14, Math.min(34, Math.round(settings.subtitle.fontSize * 0.38 * settings.subtitle.scale)))}px`,
                    fontWeight: settings.subtitle.bold ? 700 : 500,
                    color: primaryRgba,
                    WebkitTextStroke:
                      settings.subtitle.outlineSize > 0
                        ? `${Math.min(3, settings.subtitle.outlineSize * 0.35)}px ${outlineRgba}`
                        : undefined,
                    textShadow:
                      settings.subtitle.shadowOffset > 0
                        ? `${settings.subtitle.shadowOffset}px ${settings.subtitle.shadowOffset}px 4px ${shadowRgba}`
                        : "0 1px 3px rgba(0,0,0,0.8)",
                  }}
                  className="text-center tracking-wide select-none"
                >
                  字幕实时样式预览 · Subtitle Style Preview
                </div>
              </div>

              <SettingsCard>
                <SettingsRow
                  icon={<Type className="h-[18px] w-[18px]" />}
                  title="字幕字体"
                  description="设置 mpv 渲染 SRT / VTT / Strip-ASS 字幕时的默认字体"
                >
                  <CapsuleSelect<string>
                    value={settings.subtitle.fontFamily}
                    onChange={(fontFamily) => patchSubtitle({ fontFamily })}
                    widthClass="w-[216px]"
                    options={SUBTITLE_FONT_OPTIONS}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Subtitles className="h-[18px] w-[18px]" />}
                  title="字幕大小"
                >
                  <SettingsSlider
                    value={settings.subtitle.fontSize}
                    min={20}
                    max={100}
                    step={1}
                    onChange={(fontSize) => patchSubtitle({ fontSize })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="字幕位置"
                  description="100 为画面底部基准线，数值越小越靠上"
                >
                  <SettingsSlider
                    value={settings.subtitle.position}
                    min={0}
                    max={150}
                    step={1}
                    onChange={(position) => patchSubtitle({ position })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="字幕位置 (次字幕)"
                  description="顶部或次字幕垂直偏移百分比"
                >
                  <SettingsSlider
                    value={settings.subtitle.secondaryPosition}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(secondaryPosition) =>
                      patchSubtitle({ secondaryPosition })
                    }
                  />
                </SettingsRow>

                <SettingsRow title="字幕描边">
                  <SettingsSlider
                    value={settings.subtitle.outlineSize}
                    min={0}
                    max={10}
                    step={1}
                    onChange={(outlineSize) => patchSubtitle({ outlineSize })}
                  />
                </SettingsRow>

                <SettingsRow title="字幕阴影偏移">
                  <SettingsSlider
                    value={settings.subtitle.shadowOffset}
                    min={0}
                    max={10}
                    step={1}
                    onChange={(shadowOffset) => patchSubtitle({ shadowOffset })}
                  />
                </SettingsRow>

                <SettingsRow title="字幕缩放">
                  <SettingsSlider
                    value={settings.subtitle.scale}
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    formatValue={(v) => `${v.toFixed(1)}x`}
                    onChange={(scale) =>
                      patchSubtitle({ scale: Math.round(scale * 10) / 10 })
                    }
                  />
                </SettingsRow>

                <SettingsRow title="粗体">
                  <MonochromeSwitch
                    checked={settings.subtitle.bold}
                    onChange={(bold) => patchSubtitle({ bold })}
                    ariaLabel="字幕粗体"
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Palette className="h-[18px] w-[18px]" />}
                  title="字幕颜色"
                >
                  <ColorSwatchCapsule
                    value={settings.subtitle.primaryColor}
                    onChange={(primaryColor) => patchSubtitle({ primaryColor })}
                  />
                </SettingsRow>

                <SettingsRow title="字幕描边颜色">
                  <ColorSwatchCapsule
                    value={settings.subtitle.outlineColor}
                    onChange={(outlineColor) => patchSubtitle({ outlineColor })}
                  />
                </SettingsRow>

                <SettingsRow title="字幕阴影颜色">
                  <ColorSwatchCapsule
                    value={settings.subtitle.shadowColor}
                    onChange={(shadowColor) => patchSubtitle({ shadowColor })}
                  />
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* ================= 8. mpv 内核与插件 (`mpv.exe` 自动下载 + `portable.mode` + `portable_config`) ================= */}
          {section === "external_player" && (
            <>
              {/* Card 1: Live `mpv.exe` Detection + One-Click Auto-Download Wizard */}
              <div className="mb-4 rounded-[16px] border border-white/[0.08] bg-[#141920] p-[22px]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <Wrench className="h-[18px] w-[18px] text-white/80" />
                      <h2 className="text-[15px] font-semibold text-[#F5F7FA]">
                        mpv.exe 硬件解码内核检测与一键下载向导
                      </h2>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold",
                          mpvDetection?.found
                            ? "bg-[#52B54B]/18 text-[#6EE768]"
                            : "bg-[#F5B82E]/18 text-[#F5B82E]",
                        )}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {mpvDetection?.found
                          ? "已检测到可用内核"
                          : "未检测到 mpv.exe"}
                      </span>
                    </div>

                    <div className="mt-2 text-[12.5px] leading-relaxed text-white/68 break-all">
                      {mpvDetection?.found ? (
                        <>
                          <div>
                            生效路径：
                            <span className="font-mono text-[#F5F7FA]">
                              {mpvDetection.resolvedPath}
                            </span>
                          </div>
                          {mpvDetection.version && (
                            <div className="mt-0.5 text-white/55">
                              内核版本：
                              <span className="font-mono">
                                {mpvDetection.version}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div>
                          当前环境变量 PATH、Scoop、Winget 与默认目录中未找到{" "}
                          <code className="font-mono text-white/85">mpv.exe</code>
                          。您可直接点击右侧
                          <strong className="mx-1 text-[#F5F7FA]">
                            「一键下载内置 mpv」
                          </strong>
                          自动下载解压并就绪，或手动点击「选择文件」指定本地{" "}
                          <code className="font-mono">mpv.exe</code>。
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <ActionCapsuleButton
                      variant={!mpvDetection?.found ? "primary" : "secondary"}
                      disabled={downloadingMpv}
                      onClick={() => void handleAutoDownloadMpv()}
                    >
                      {downloadingMpv ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {mpvDetection?.found
                          ? "更新内置 mpv"
                          : "一键下载内置 mpv"}
                      </span>
                    </ActionCapsuleButton>

                    <ActionCapsuleButton
                      onClick={() =>
                        void runDetectMpv(mpvPathInput.trim() || undefined)
                      }
                      disabled={detectingMpv || downloadingMpv}
                    >
                      <RefreshCw
                        className={cn(
                          "h-3.5 w-3.5",
                          detectingMpv && "animate-spin",
                        )}
                      />
                      <span>重新检测</span>
                    </ActionCapsuleButton>

                    <ActionCapsuleButton
                      variant={mpvDetection?.found ? "primary" : "secondary"}
                      disabled={downloadingMpv}
                      onClick={() => void handlePickMpvExecutable()}
                    >
                      选择文件
                    </ActionCapsuleButton>
                  </div>
                </div>

                {/* Live Progress Sub-Panel (`config://mpv-download-progress`) */}
                {downloadProgress && (
                  <div className="mt-3.5 rounded-[12px] border border-white/[0.10] bg-[#0B1118]/75 px-4 py-3">
                    <div className="flex items-center justify-between gap-3 text-[12.5px]">
                      <div className="flex min-w-0 items-center gap-2">
                        {downloadProgress.stage === "done" ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#52B54B]" />
                        ) : downloadProgress.stage === "error" ? (
                          <AlertCircle className="h-4 w-4 shrink-0 text-[#FF5A5F]" />
                        ) : (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white" />
                        )}
                        <span
                          className={cn(
                            "truncate",
                            downloadProgress.stage === "error"
                              ? "text-[#FF8084]"
                              : "text-white/88",
                          )}
                        >
                          {downloadProgress.message}
                        </span>
                      </div>

                      <div className="shrink-0 font-semibold text-[#F5F7FA] tabular-nums">
                        {downloadProgress.downloadedBytes > 0 && (
                          <span className="mr-2 text-[11.5px] font-normal text-white/60">
                            {formatBytes(downloadProgress.downloadedBytes)}
                            {downloadProgress.totalBytes
                              ? ` / ${formatBytes(downloadProgress.totalBytes)}`
                              : ""}
                          </span>
                        )}
                        {downloadPct !== null && (
                          <span>{Math.round(downloadPct)}%</span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 h-[6px] w-full overflow-hidden rounded-full bg-[#262D36]">
                      {downloadProgress.stage === "fetching_release" ||
                      downloadProgress.stage === "extracting" ? (
                        <div className="h-full w-2/5 animate-pulse rounded-full bg-[#F5F7FA]" />
                      ) : downloadProgress.stage === "error" ? (
                        <div className="h-full w-full rounded-full bg-[#FF5A5F]/65" />
                      ) : (
                        <div
                          style={{
                            width: `${downloadProgress.stage === "done" ? 100 : (downloadPct ?? 12)}%`,
                          }}
                          className="h-full rounded-full bg-[#F5F7FA] transition-[width] duration-150"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Manual mpv.exe path input capsule */}
                <div className="mt-4 flex items-center gap-2.5 border-t border-white/[0.08] pt-4">
                  <input
                    type="text"
                    value={mpvPathInput}
                    onChange={(e) => setMpvPathInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleSaveManualMpvPath();
                    }}
                    placeholder="留空则自动按 ./mpv / PATH / Scoop / Winget / Program Files 探测，也可手动粘贴 mpv.exe 绝对路径"
                    className="h-[38px] flex-1 rounded-full border border-white/[0.12] bg-[#20262E] px-4 font-mono text-[12.5px] text-[#F5F7FA] placeholder:font-sans placeholder:text-white/40 outline-none focus:border-white/45 transition"
                  />
                  <ActionCapsuleButton
                    onClick={() => void handleSaveManualMpvPath()}
                  >
                    保存路径
                  </ActionCapsuleButton>
                  {settings.player.mpvPath && (
                    <ActionCapsuleButton
                      onClick={() => {
                        setMpvPathInput("");
                        void updateSettings({
                          ...settings,
                          player: { ...settings.player, mpvPath: "" },
                        }).then(() => runDetectMpv(undefined));
                        showNotice("已清除自定义路径，恢复自动探测");
                      }}
                    >
                      重置
                    </ActionCapsuleButton>
                  )}
                </div>
              </div>

              {/* Card 2: Portable Mode (`portable.mode`) & One-Click Portable Packaging */}
              <SettingsCard>
                <SettingsRow
                  icon={<Box className="h-[18px] w-[18px]" />}
                  title="便携绿色模式 (portable.mode)"
                  description={
                    <div>
                      <div className="mb-1 flex items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            portableStatus?.isPortableMode
                              ? "border border-[#52B54B]/30 bg-[#52B54B]/18 text-[#7EE276]"
                              : "bg-white/[0.08] text-white/70",
                          )}
                        >
                          {portableStatus?.isPortableMode
                            ? "便携模式运行中"
                            : "系统目录模式 (AppData)"}
                        </span>
                        {portableStatus && !portableStatus.canWriteExeDir && (
                          <span className="text-[11px] text-[#F5B82E]">
                            当前程序目录只读，无法写入 portable.mode
                          </span>
                        )}
                      </div>
                      <span>
                        开启后在程序同级目录创建{" "}
                        <code className="font-mono text-white/85">
                          portable.mode
                        </code>{" "}
                        标记，服务器配置、设置、缓存与{" "}
                        <code className="font-mono text-white/85">
                          portable_config
                        </code>{" "}
                        均保存在程序目录{" "}
                        <code className="font-mono text-white/85">./data</code>{" "}
                        下，拷入 U 盘或移动目录即开即用（亦可执行{" "}
                        <code className="font-mono text-white/85">
                          npm run package:portable
                        </code>{" "}
                        一键构建便携绿色压缩包）。
                      </span>
                    </div>
                  }
                >
                  <MonochromeSwitch
                    checked={Boolean(portableStatus?.isPortableMode)}
                    disabled={
                      togglingPortable ||
                      Boolean(portableStatus && !portableStatus.canWriteExeDir)
                    }
                    onChange={(next) => void handleTogglePortableMode(next)}
                    ariaLabel="便携绿色模式"
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<HardDrive className="h-[18px] w-[18px]" />}
                  title="当前数据存储根目录"
                  description={
                    <span className="font-mono text-[11.5px]">
                      {portableStatus?.dataRootDir ||
                        pathsInfo?.appDataDir ||
                        "正在读取路径..."}
                    </span>
                  }
                >
                  <ActionCapsuleButton
                    onClick={() => void handleOpenDataRootDir()}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>打开数据目录</span>
                  </ActionCapsuleButton>
                </SettingsRow>
              </SettingsCard>

              {/* Card 3: Dedicated `portable_config` Plugin & Shader Manager */}
              <div className="mb-4 rounded-[16px] border border-white/[0.08] bg-[#141920] p-[22px]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <FolderOpen className="h-[18px] w-[18px] text-white/80" />
                      <h2 className="text-[15px] font-semibold text-[#F5F7FA]">
                        portable_config 插件与着色器目录
                      </h2>
                    </div>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-white/65">
                      内置播放器底层渲染自动挂载{" "}
                      <code className="font-mono text-white/85">
                        --config-dir
                      </code>{" "}
                      至此专属目录，并已预置全套 14 个{" "}
                      <code className="font-mono text-white/85">
                        Anime4K_*.glsl
                      </code>{" "}
                      实时超分与线条还原着色器。您也可将自定义{" "}
                      <code className="font-mono text-white/85">.lua</code>{" "}
                      扩展脚本放入{" "}
                      <code className="font-mono text-white/85">scripts/</code>
                      、将额外{" "}
                      <code className="font-mono text-white/85">.glsl</code>{" "}
                      着色器放入{" "}
                      <code className="font-mono text-white/85">shaders/</code>{" "}
                      或编辑{" "}
                      <code className="font-mono text-white/85">mpv.conf</code>{" "}
                      直接生效。
                    </p>
                  </div>

                  <ActionCapsuleButton
                    variant="primary"
                    onClick={() => void handleOpenPortableConfig()}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>打开 portable_config 目录</span>
                  </ActionCapsuleButton>
                </div>

                {/* Resolved Sub-Directories Breakdown */}
                <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-white/[0.08] pt-4 md:grid-cols-2">
                  <div className="rounded-[12px] border border-white/[0.06] bg-white/[0.03] p-3">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85">
                      <FolderOpen className="h-3.5 w-3.5 text-white/60" />
                      <span>配置根目录 (portableConfigDir)</span>
                    </div>
                    <div className="mt-1 font-mono text-[11.5px] text-white/60 break-all">
                      {portableDir}
                    </div>
                  </div>

                  <div className="rounded-[12px] border border-white/[0.06] bg-white/[0.03] p-3">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85">
                      <FileCode2 className="h-3.5 w-3.5 text-white/60" />
                      <span>Lua / JS 插件目录 (scripts/)</span>
                    </div>
                    <div className="mt-1 font-mono text-[11.5px] text-white/60 break-all">
                      {`${portableDir}${sep}scripts${sep}`}
                    </div>
                  </div>

                  <div className="rounded-[12px] border border-white/[0.06] bg-white/[0.03] p-3">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85">
                      <Sparkles className="h-3.5 w-3.5 text-white/60" />
                      <span>GLSL 超分着色器目录 (shaders/)</span>
                    </div>
                    <div className="mt-1 font-mono text-[11.5px] text-white/60 break-all">
                      {`${portableDir}${sep}shaders${sep}`}
                    </div>
                  </div>

                  <div className="rounded-[12px] border border-white/[0.06] bg-white/[0.03] p-3">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85">
                      <FileCode2 className="h-3.5 w-3.5 text-white/60" />
                      <span>核心配置文件 (mpv.conf)</span>
                    </div>
                    <div className="mt-1 font-mono text-[11.5px] text-white/60 break-all">
                      {`${portableDir}${sep}mpv.conf`}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ================= 9. 弹幕 (`53_settings_danmaku.png`) ================= */}
          {section === "danmaku" && (
            <>
              {/* Card 1: Enable & Max Row Counts */}
              <SettingsCard>
                <SettingsRow
                  icon={<MessageSquareText className="h-[18px] w-[18px]" />}
                  title="开启弹幕"
                  description="内置已默认启用 Bilibili 免配置弹幕源（自动匹配番剧、电影、剧集与视频），亦支持导入本地 XML 与配置弹弹Play接口"
                >
                  <MonochromeSwitch
                    checked={settings.danmaku.enabled}
                    onChange={(enabled) => patchDanmaku({ enabled })}
                    ariaLabel="开启弹幕"
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<AlignJustify className="h-[18px] w-[18px]" />}
                  title="滚动弹幕最大行数"
                >
                  <SettingsSlider
                    value={settings.danmaku.rowsScroll}
                    min={1}
                    max={20}
                    step={1}
                    onChange={(rowsScroll) => patchDanmaku({ rowsScroll })}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<PanelTop className="h-[18px] w-[18px]" />}
                  title="顶部弹幕最大行数"
                >
                  <SettingsSlider
                    value={settings.danmaku.rowsTop}
                    min={0}
                    max={15}
                    step={1}
                    onChange={(rowsTop) => patchDanmaku({ rowsTop })}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<PanelBottom className="h-[18px] w-[18px]" />}
                  title="底部弹幕最大行数"
                >
                  <SettingsSlider
                    value={settings.danmaku.rowsBottom}
                    min={0}
                    max={15}
                    step={1}
                    onChange={(rowsBottom) => patchDanmaku({ rowsBottom })}
                  />
                </SettingsRow>
              </SettingsCard>

              {/* Card 2: Scale, Gap, Opacity, Speed & Speed Sync (`53_settings_danmaku.png`) */}
              <SettingsCard>
                <SettingsRow
                  icon={<Type className="h-[18px] w-[18px]" />}
                  title="弹幕缩放"
                >
                  <SettingsSlider
                    value={settings.danmaku.scale}
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    formatValue={(v) => `${v.toFixed(1)}x`}
                    onChange={(scale) =>
                      patchDanmaku({ scale: Math.round(scale * 10) / 10 })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<ArrowUpDown className="h-[18px] w-[18px]" />}
                  title="弹幕行间距"
                >
                  <SettingsSlider
                    value={settings.danmaku.gap}
                    min={0}
                    max={24}
                    step={2}
                    formatValue={(v) => `${v}px`}
                    onChange={(gap) => patchDanmaku({ gap })}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Blend className="h-[18px] w-[18px]" />}
                  title="弹幕透明度"
                >
                  <SettingsSlider
                    value={settings.danmaku.opacity}
                    min={10}
                    max={100}
                    step={5}
                    formatValue={(v) => `${v}%`}
                    onChange={(opacity) => patchDanmaku({ opacity })}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Gauge className="h-[18px] w-[18px]" />}
                  title="弹幕滚动速度"
                >
                  <SettingsSlider
                    value={settings.danmaku.speed}
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    formatValue={(v) => `${v.toFixed(1)}x`}
                    onChange={(speed) =>
                      patchDanmaku({ speed: Math.round(speed * 10) / 10 })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Repeat className="h-[18px] w-[18px]" />}
                  title="弹幕速度同步播放倍速"
                  description="开启后，弹幕滚动速度会乘以当前视频播放倍速"
                >
                  <MonochromeSwitch
                    checked={settings.danmaku.followPlaybackSpeed}
                    onChange={(followPlaybackSpeed) =>
                      patchDanmaku({ followPlaybackSpeed })
                    }
                    ariaLabel="弹幕速度同步播放倍速"
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<PanelTop className="h-[18px] w-[18px]" />}
                  title="弹幕显示区域"
                  description="限制弹幕占用的画面纵向比例"
                >
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: "1/4屏", value: 0.25 },
                      { label: "半屏", value: 0.5 },
                      { label: "3/4屏", value: 0.75 },
                      { label: "全屏", value: 1.0 },
                    ].map((opt) => {
                      const active =
                        Math.abs((settings.danmaku.displayArea ?? 1.0) - opt.value) < 0.05;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => patchDanmaku({ displayArea: opt.value })}
                          className={cn(
                            "h-[28px] rounded-full border px-3 text-[12px] font-medium transition",
                            active
                              ? "border-white/40 bg-[#F5F7FA] text-[#0E1318]"
                              : "border-white/[0.12] bg-[#20262E] text-white/75 hover:bg-[#2A313B] hover:text-white",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </SettingsRow>

                <SettingsRow
                  icon={<PanelBottom className="h-[18px] w-[18px]" />}
                  title="防挡底部字幕"
                  description="为底部字幕区域保留安全留白，避免弹幕遮挡字幕"
                >
                  <MonochromeSwitch
                    checked={settings.danmaku.preventSubtitleOverlap ?? true}
                    onChange={(preventSubtitleOverlap) =>
                      patchDanmaku({ preventSubtitleOverlap })
                    }
                    ariaLabel="防挡底部字幕"
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Type className="h-[18px] w-[18px]" />}
                  title="文字描边样式"
                >
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { label: "标准描边", value: "stroke" },
                        { label: "粗描边", value: "heavy" },
                        { label: "投影", value: "shadow" },
                        { label: "无", value: "none" },
                      ] as const
                    ).map((opt) => {
                      const active =
                        (settings.danmaku.outlineStyle || "stroke") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => patchDanmaku({ outlineStyle: opt.value })}
                          className={cn(
                            "h-[28px] rounded-full border px-3 text-[12px] font-medium transition",
                            active
                              ? "border-white/40 bg-[#F5F7FA] text-[#0E1318]"
                              : "border-white/[0.12] bg-[#20262E] text-white/75 hover:bg-[#2A313B] hover:text-white",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </SettingsRow>

                <SettingsRow
                  icon={<AlignJustify className="h-[18px] w-[18px]" />}
                  title="同屏最大弹幕数"
                  description="设为 0 表示不限制同屏数量"
                >
                  <SettingsSlider
                    value={settings.danmaku.maxOnScreen ?? 0}
                    min={0}
                    max={200}
                    step={10}
                    formatValue={(v) => (v === 0 ? "不限" : `${v}条`)}
                    onChange={(maxOnScreen) => patchDanmaku({ maxOnScreen })}
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<Sparkles className="h-[18px] w-[18px]" />}
                  title="合并短时重复弹幕"
                  description="2.5 秒内相同内容的弹幕自动合并显示为「文本 ×N」"
                >
                  <MonochromeSwitch
                    checked={Boolean(settings.danmaku.mergeDuplicates)}
                    onChange={(mergeDuplicates) =>
                      patchDanmaku({ mergeDuplicates })
                    }
                    ariaLabel="合并短时重复弹幕"
                  />
                </SettingsRow>
              </SettingsCard>

              {/* Card 2.5: Type & Keyword Blocking */}
              <SettingsCard>
                <SettingsRow
                  icon={<MessageSquareText className="h-[18px] w-[18px]" />}
                  title="按类型屏蔽弹幕"
                  description="勾选后将在所有视频中自动屏蔽对应类型的弹幕"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: "blockScroll", label: "滚动" },
                        { key: "blockTop", label: "顶部" },
                        { key: "blockBottom", label: "底部" },
                        { key: "blockColor", label: "彩色" },
                      ] as const
                    ).map((item) => {
                      const active = Boolean(settings.danmaku[item.key]);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => patchDanmaku({ [item.key]: !active })}
                          className={cn(
                            "h-[28px] rounded-full border px-3 text-[12px] font-medium transition",
                            active
                              ? "border-[#FF6B6B]/45 bg-[#FF6B6B]/16 text-[#FF9B9B]"
                              : "border-white/[0.12] bg-[#20262E] text-white/75 hover:bg-[#2A313B] hover:text-white",
                          )}
                        >
                          {active ? `已屏蔽${item.label}` : item.label}
                        </button>
                      );
                    })}
                  </div>
                </SettingsRow>

                <SettingsRow
                  icon={<MessageSquareText className="h-[18px] w-[18px]" />}
                  title="关键词 / 正则屏蔽词"
                  description="支持普通关键词与 /正则/ 语法，点击右侧按钮打开屏蔽词列表管理"
                >
                  <button
                    type="button"
                    onClick={() => setKeywordModalOpen(true)}
                    className="inline-flex h-[34px] items-center gap-2 rounded-full border border-white/[0.14] bg-[#20262E] px-4 text-[12.5px] font-medium text-[#F5F7FA] hover:bg-[#2A313B] transition"
                  >
                    <span>管理屏蔽词</span>
                    <span className="rounded-full bg-white/[0.12] px-2 py-0.5 text-[11px] text-white/85 tabular-nums">
                      {(settings.danmaku.blockedKeywords ?? []).length} 条
                    </span>
                  </button>
                </SettingsRow>
              </SettingsCard>

              {keywordModalOpen && (
                <div
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget) {
                      setKeywordModalOpen(false);
                    }
                  }}
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px]"
                >
                  <div className="w-[460px] max-w-full rounded-[20px] border border-white/[0.12] bg-[#161B22] p-6 text-[#F5F7FA] shadow-[0_24px_64px_rgba(0,0,0,0.7)]">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-[16px] font-bold">弹幕屏蔽词管理</h3>
                        <span className="rounded-full bg-white/[0.10] px-2 py-0.5 text-[11px] font-medium text-white/75 tabular-nums">
                          共 {(settings.danmaku.blockedKeywords ?? []).length} 条
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setKeywordModalOpen(false)}
                        aria-label="关闭屏蔽词管理"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/75 hover:bg-[#2C333C] hover:text-white transition"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-4 flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        value={newKeywordRule}
                        onChange={(e) => setNewKeywordRule(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const trimmed = newKeywordRule.trim();
                            if (!trimmed) return;
                            const existing = settings.danmaku.blockedKeywords ?? [];
                            if (!existing.includes(trimmed)) {
                              patchDanmaku({ blockedKeywords: [...existing, trimmed] });
                            }
                            setNewKeywordRule("");
                          }
                        }}
                        placeholder="输入关键词，或 /正则/（例如 /剧透|刷屏/）"
                        className="h-[38px] flex-1 rounded-full border border-white/[0.12] bg-[#22272E] px-4 text-[13px] text-[#F5F7FA] placeholder:text-white/40 outline-none focus:border-white/45 transition"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const trimmed = newKeywordRule.trim();
                          if (!trimmed) return;
                          const existing = settings.danmaku.blockedKeywords ?? [];
                          if (!existing.includes(trimmed)) {
                            patchDanmaku({ blockedKeywords: [...existing, trimmed] });
                          }
                          setNewKeywordRule("");
                        }}
                        className="inline-flex h-[38px] shrink-0 items-center gap-1 rounded-full bg-[#F5F7FA] px-4 text-[13px] font-semibold text-[#0E1318] hover:bg-white transition"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>添加</span>
                      </button>
                    </div>

                    <div className="mt-3.5 max-h-[300px] divide-y divide-white/[0.06] overflow-y-auto rounded-[14px] border border-white/[0.08] bg-[#10141A]">
                      {(settings.danmaku.blockedKeywords ?? []).length === 0 ? (
                        <div className="py-10 text-center text-[12.5px] text-white/45">
                          暂无屏蔽词，在上方输入关键词或 /正则/ 后点击添加
                        </div>
                      ) : (
                        (settings.danmaku.blockedKeywords ?? []).map((rule, idx) => {
                          const isRegex =
                            rule.length >= 2 &&
                            rule.startsWith("/") &&
                            rule.lastIndexOf("/") > 0;
                          return (
                            <div
                              key={`${rule}-${idx}`}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px] hover:bg-white/[0.04] transition"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <span className="w-5 shrink-0 text-right text-[11px] text-white/35 tabular-nums">
                                  {idx + 1}
                                </span>
                                {isRegex && (
                                  <span className="shrink-0 rounded-full border border-[#00AEEC]/35 bg-[#00AEEC]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#63D2FF]">
                                    正则
                                  </span>
                                )}
                                <span className="truncate text-white/90">{rule}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = (
                                    settings.danmaku.blockedKeywords ?? []
                                  ).filter((item) => item !== rule);
                                  patchDanmaku({ blockedKeywords: next });
                                }}
                                aria-label={`删除屏蔽词 ${rule}`}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/45 hover:bg-[#FF5A5F]/15 hover:text-[#FF7A7E] transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between">
                      {(settings.danmaku.blockedKeywords ?? []).length > 0 ? (
                        <button
                          type="button"
                          onClick={() => patchDanmaku({ blockedKeywords: [] })}
                          className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-[#FF5A5F]/30 bg-[#FF5A5F]/12 px-3.5 text-[12px] font-medium text-[#FF8A8E] hover:bg-[#FF5A5F]/20 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>清空全部</span>
                        </button>
                      ) : (
                        <div />
                      )}

                      <button
                        type="button"
                        onClick={() => setKeywordModalOpen(false)}
                        className="h-[34px] rounded-full bg-[#F5F7FA] px-5 text-[13px] font-semibold text-[#0E1318] hover:bg-white transition"
                      >
                        完成
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Card 3: Multi-Source Provider Info + Optional DandanPlay / danmu_api Credentials */}
              <SettingsCard>
                <SettingsRow
                  icon={<Sparkles className="h-[18px] w-[18px]" />}
                  title="内置 Bilibili 免配置弹幕源（默认开启）"
                  description="无需填写任何密钥即可自动检索并加载 B站番剧、影视与视频弹幕；下方弹弹Play开放平台密钥仅在您需要聚合更多源时选填"
                >
                  <span className="rounded-full border border-[#52B54B]/30 bg-[#52B54B]/18 px-3 py-1 text-[11.5px] font-semibold text-[#7EE276]">
                    免配置已就绪
                  </span>
                </SettingsRow>

                <SettingsRow
                  icon={<Globe className="h-[18px] w-[18px]" />}
                  title="弹弹Play / danmu_api 接口地址"
                  description="默认官方地址 https://api.dandanplay.net（需填下方 AppId/Secret），或填入免密钥的自建 danmu_api 反代地址"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={danmakuApiInput}
                      onChange={(e) => setDanmakuApiInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveDandanCredentials();
                      }}
                      placeholder="https://api.dandanplay.net"
                      className="h-[36px] w-[236px] rounded-full border border-white/[0.12] bg-[#20262E] px-4 font-mono text-[12.5px] text-[#F5F7FA] outline-none focus:border-white/45 transition"
                    />
                    {settings.danmaku.apiBaseUrl !==
                      DEFAULT_DANMAKU_SETTINGS.apiBaseUrl && (
                      <ActionCapsuleButton
                        onClick={() => {
                          setDanmakuApiInput(
                            DEFAULT_DANMAKU_SETTINGS.apiBaseUrl,
                          );
                          patchDanmaku({
                            apiBaseUrl: DEFAULT_DANMAKU_SETTINGS.apiBaseUrl,
                          });
                          showNotice("已恢复默认接口地址");
                        }}
                      >
                        恢复默认
                      </ActionCapsuleButton>
                    )}
                  </div>
                </SettingsRow>

                <SettingsRow
                  icon={<KeyRound className="h-[18px] w-[18px]" />}
                  title="弹弹Play AppId (选填)"
                  description="用于计算官方 X-AppId 请求头，留空时自动仅使用免配置 Bilibili 弹幕源"
                >
                  <input
                    type="text"
                    value={dandanAppIdInput}
                    onChange={(e) => setDandanAppIdInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveDandanCredentials();
                    }}
                    placeholder="选填：X-AppId"
                    className="h-[36px] w-[236px] rounded-full border border-white/[0.12] bg-[#20262E] px-4 font-mono text-[12.5px] text-[#F5F7FA] placeholder:font-sans placeholder:text-white/40 outline-none focus:border-white/45 transition"
                  />
                </SettingsRow>

                <SettingsRow
                  icon={<KeyRound className="h-[18px] w-[18px]" />}
                  title="弹弹Play AppSecret (选填)"
                  description="用于本地签名 X-Signature (SHA-256)，仅保存在本机 settings.json 中"
                >
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <input
                        type={showDandanSecret ? "text" : "password"}
                        value={dandanAppSecretInput}
                        onChange={(e) => setDandanAppSecretInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveDandanCredentials();
                        }}
                        placeholder="选填：AppSecret"
                        className="h-[36px] w-[216px] rounded-full border border-white/[0.12] bg-[#20262E] pl-4 pr-9 font-mono text-[12.5px] text-[#F5F7FA] placeholder:font-sans placeholder:text-white/40 outline-none focus:border-white/45 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowDandanSecret((v) => !v)}
                        aria-label={showDandanSecret ? "隐藏密钥" : "显示密钥"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/55 hover:text-white transition"
                      >
                        {showDandanSecret ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <ActionCapsuleButton onClick={handleSaveDandanCredentials}>
                      保存配置
                    </ActionCapsuleButton>
                  </div>
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* ================= 10. 关于 Embyv (`54_settings_about.png`) ================= */}
          {section === "about" && (
            <>
              {/* Embyv Brand Hero Showcase Card */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-6 rounded-[16px] border border-white/[0.08] bg-[#141920] p-6">
                <div className="flex items-center gap-5">
                  <div className="relative shrink-0">
                    <div className="pointer-events-none absolute -inset-2 rounded-[22px] bg-gradient-to-tr from-[#34D399]/30 via-[#2DD4BF]/25 to-[#22D3EE]/30 blur-xl" />
                    <img
                      src="/embyv-icon.png"
                      alt="Embyv"
                      className="relative h-[72px] w-[72px] rounded-[16px] object-cover shadow-[0_8px_28px_rgba(16,185,129,0.28)] ring-1 ring-white/[0.12]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-[22px] font-bold tracking-tight text-[#F5F7FA]">
                        Embyv
                      </span>
                      <span className="rounded-full border border-[#34D399]/30 bg-[#34D399]/15 px-2.5 py-0.5 font-mono text-[12px] font-semibold text-[#6EE7B7]">
                        v0.2.3
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px] text-white/68">
                      轻量、极简的 Emby + mpv 桌面端影视播放器
                    </p>
                  </div>
                </div>

                <ActionCapsuleButton
                  onClick={() =>
                    showNotice("当前 Embyv 已是最新版本 v0.2.3")
                  }
                >
                  检查更新
                </ActionCapsuleButton>
              </div>

              {/* Tech Stack & Credits Card */}
              <SettingsCard>
                <SettingsRow
                  icon={<Layers className="h-[18px] w-[18px]" />}
                  title="Tauri v2 + React"
                  description="原生轻量桌面宿主 + Win32 DirectComposition 透明直通暗色自绘 OSD 界面"
                />

                <SettingsRow
                  icon={<Cpu className="h-[18px] w-[18px]" />}
                  title="mpv 内核 + portable_config"
                  description="D3D11 硬件解码直连渲染、Named Pipe JSON IPC 实时双向通信，完整支持自定义 Lua 脚本与着色器"
                  onClick={() =>
                    void handleOpenExternalUrl("https://mpv.io/manual/master/")
                  }
                >
                  <ExternalLink className="h-4 w-4 text-white/55" />
                </SettingsRow>

                <SettingsRow
                  icon={<Sparkles className="h-[18px] w-[18px]" />}
                  title="bloc97/Anime4K v4.0.1 (MIT)"
                  description="内置 14 款官方训练残差 CNN 实时动漫超分与线条还原 GLSL 着色器"
                  onClick={() =>
                    void handleOpenExternalUrl(
                      "https://github.com/bloc97/Anime4K/releases/tag/v4.0.1",
                    )
                  }
                >
                  <ExternalLink className="h-4 w-4 text-white/55" />
                </SettingsRow>

                <SettingsRow
                  icon={<MessageSquareText className="h-[18px] w-[18px]" />}
                  title="Bilibili / 弹弹Play 弹幕引擎"
                  description="免配置 Bilibili WBI 自动匹配 + 弹弹Play 官方签名鉴权 + 本地 XML 导入 + 高帧率 HiDPI Canvas 渲染"
                />
              </SettingsCard>

              {/* Local Paths Card */}
              <SettingsCard>
                <SettingsRow
                  icon={<Info className="h-[18px] w-[18px]" />}
                  title="本地设置存储文件"
                  description={
                    pathsInfo?.settingsFile || "AppData/settings.json"
                  }
                />

                <SettingsRow
                  title="运行日志目录"
                  description={pathsInfo?.logsDir || "AppData/logs"}
                />
              </SettingsCard>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
