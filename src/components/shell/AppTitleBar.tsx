import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  Download,
  Globe,
  Heart,
  Home,
  Minus,
  RefreshCw,
  Search,
  Settings,
  X,
} from "lucide-react";
import { systemApi } from "@/services";
import { cn } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type { LibrarySubTab } from "@/types";
import { EmbyBrandIcon, EmbyvAppIcon } from "./EmbyBrandIcon";
import { ServerPanelPopover } from "./ServerPanelPopover";
import {
  emitBrowseRefresh,
  setCollectionsTab,
  setHomeAggregateMode,
  useCollectionsTabBridge,
} from "./browseBridge";

interface AppTitleBarProps {
  onRefresh?: () => void;
}

const LIBRARY_SUB_TABS: { key: LibrarySubTab; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "resume", label: "继续观看" },
  { key: "favorites", label: "收藏" },
  { key: "genres", label: "类型" },
  { key: "tags", label: "标签" },
  { key: "collections", label: "合集" },
  { key: "folders", label: "文件夹" },
];

/**
 * Custom Frameless Glassmorphic AppBar (`01_home.png`, `08_movies_library_grid.png`, `17_movie_detail_hero.png`, `24_person_detail.png`, `31_collections_page.png`, `32_collection_detail.png`, `39_settings_general.png`)
 */
export const AppTitleBar: React.FC<AppTitleBarProps> = ({ onRefresh }) => {
  const {
    currentRoute,
    canGoBack,
    popRoute,
    pushRoute,
    replaceRoute,
    openSettings,
    activeServer,
    settings,
  } = useAppStore();

  const [serverPopoverOpen, setServerPopoverOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloadTab, setDownloadTab] = useState<"active" | "done">("active");
  const [spinning, setSpinning] = useState(false);
  const [collectionsTab, updateCollectionsTab] = useCollectionsTabBridge();

  // Reset Collections 2-tab capsule to "boxsets" whenever entering `collections`
  useEffect(() => {
    if (currentRoute.kind === "collections") {
      setCollectionsTab("boxsets");
    }
  }, [currentRoute.kind]);

  const handleMinimize = () => {
    void getCurrentWindow().minimize().catch(() => undefined);
  };

  const handleToggleMaximize = () => {
    void getCurrentWindow().toggleMaximize().catch(() => undefined);
  };

  const handleClose = async () => {
    if (settings.general.minimizeToTray) {
      try {
        await systemApi.hideToTray();
        return;
      } catch {
        // Fallback to standard window close if running outside Tauri host
      }
    }
    void getCurrentWindow().close().catch(() => undefined);
  };

  const handleTriggerRefresh = () => {
    setSpinning(true);
    onRefresh?.();
    emitBrowseRefresh();
    window.setTimeout(() => setSpinning(false), 600);
  };

  const isHomeRoute = currentRoute.kind === "home";
  const isLibraryRoute = currentRoute.kind === "library";
  const isCollectionsRoute = currentRoute.kind === "collections";
  const isMediaHeroDetailRoute =
    currentRoute.kind === "movie-detail" || currentRoute.kind === "series-detail";
  const isEntityDetailRoute =
    currentRoute.kind === "person-detail" || currentRoute.kind === "collection-detail";
  const isSearchRoute = currentRoute.kind === "search";
  const isSettingsRoute = currentRoute.kind === "settings";

  const secondaryTitle = (() => {
    switch (currentRoute.kind) {
      case "library":
        return currentRoute.libraryName;
      case "collections":
        return currentRoute.title || "合集";
      case "settings":
        return "设置";
      // `person-detail`, `collection-detail`, `movie-detail`, `series-detail`, `search` have NO title next to `←`
      default:
        return "";
    }
  })();

  const activeHomeSegment: "home" | "favorites" =
    isHomeRoute && currentRoute.topTab === "favorites" ? "favorites" : "home";

  return (
    <>
      <header
        data-tauri-drag-region
        className={cn(
          "fixed inset-x-0 top-0 z-40 flex h-16 w-full select-none items-center justify-between px-5 transition-colors duration-200",
          isHomeRoute || isMediaHeroDetailRoute
            ? "bg-gradient-to-b from-[#0B1118]/65 via-[#0B1118]/20 to-transparent"
            : "bg-[#0B1118]/90 backdrop-blur-xl",
        )}
      >
        {/* Left Zone: Server Account Pill (Home) OR Circular Back Arrow + Optional Title (Secondary) */}
        <div className="relative flex min-w-[180px] items-center gap-3">
          {isHomeRoute ? (
            <>
              <button
                type="button"
                onClick={() => setServerPopoverOpen((prev) => !prev)}
                className="glass-pill flex h-9 min-w-[128px] max-w-[224px] items-center justify-between gap-2.5 rounded-full pl-2.5 pr-3 text-[13.5px] font-medium text-[#F5F7FA] hover:bg-white/[0.12] transition"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {activeServer ? (
                    <EmbyBrandIcon size="md" />
                  ) : (
                    <EmbyvAppIcon size={20} />
                  )}
                  <span className="truncate">
                    {activeServer ? activeServer.displayName : "Embyv · 添加服务器"}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-white/70 transition-transform duration-200",
                    serverPopoverOpen && "rotate-180",
                  )}
                />
              </button>

              {serverPopoverOpen && (
                <ServerPanelPopover onClose={() => setServerPopoverOpen(false)} />
              )}
            </>
          ) : (
            <div className="flex items-center gap-3">
              {canGoBack && (
                <button
                  type="button"
                  onClick={popRoute}
                  title="返回"
                  className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-[#F5F7FA] hover:bg-white/[0.14] transition"
                >
                  <ArrowLeft className="h-4 w-4 stroke-[2]" />
                </button>
              )}
              {secondaryTitle && (
                <span className="max-w-[220px] truncate text-[16px] font-bold tracking-tight text-[#F5F7FA]">
                  {secondaryTitle}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Center Zone: Home Capsule / Library 7-Tab Capsule / Collections 2-Tab Capsule (`31_collections_page.png`) */}
        <div data-tauri-drag-region className="flex flex-1 items-center justify-center px-2">
          {isHomeRoute && (
            <nav className="glass-pill inline-flex h-[38px] items-center gap-0.5 rounded-full p-[3px]">
              <button
                type="button"
                onClick={() => {
                  setHomeAggregateMode(false);
                  replaceRoute({ kind: "home", topTab: "home" });
                }}
                className={cn(
                  "inline-flex h-[30px] items-center gap-1.5 rounded-full px-6 text-[13px] font-medium transition",
                  activeHomeSegment === "home"
                    ? "bg-[#434A54] text-white shadow-sm"
                    : "text-white/75 hover:text-white",
                )}
              >
                <Home className="h-3.5 w-3.5" />
                <span>首页</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHomeAggregateMode(false);
                  replaceRoute({ kind: "home", topTab: "favorites" });
                }}
                className={cn(
                  "inline-flex h-[30px] items-center gap-1.5 rounded-full px-6 text-[13px] font-medium transition",
                  activeHomeSegment === "favorites"
                    ? "bg-[#434A54] text-white shadow-sm"
                    : "text-white/75 hover:text-white",
                )}
              >
                <Heart className="h-3.5 w-3.5" />
                <span>收藏</span>
              </button>
            </nav>
          )}

          {isLibraryRoute && (
            <nav className="glass-pill inline-flex h-[38px] items-center gap-0.5 rounded-full p-[3px]">
              {LIBRARY_SUB_TABS.map((tab) => {
                const active = (currentRoute.subTab ?? "all") === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() =>
                      replaceRoute({
                        ...currentRoute,
                        subTab: tab.key,
                      })
                    }
                    className={cn(
                      "inline-flex h-[30px] items-center rounded-full px-4 text-[13px] font-medium transition",
                      active
                        ? "bg-[#434A54] text-white shadow-sm"
                        : "text-white/75 hover:text-white",
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          )}

          {isCollectionsRoute && (
            <nav className="glass-pill inline-flex h-[38px] items-center gap-0.5 rounded-full p-[3px]">
              <button
                type="button"
                onClick={() => updateCollectionsTab("boxsets")}
                className={cn(
                  "inline-flex h-[30px] items-center rounded-full px-6 text-[13px] font-medium transition",
                  collectionsTab === "boxsets"
                    ? "bg-[#434A54] text-white shadow-sm"
                    : "text-white/75 hover:text-white",
                )}
              >
                合集
              </button>
              <button
                type="button"
                onClick={() => updateCollectionsTab("favorites")}
                className={cn(
                  "inline-flex h-[30px] items-center rounded-full px-6 text-[13px] font-medium transition",
                  collectionsTab === "favorites"
                    ? "bg-[#434A54] text-white shadow-sm"
                    : "text-white/75 hover:text-white",
                )}
              >
                收藏
              </button>
            </nav>
          )}
        </div>

        {/* Right Zone: Contextual Circular Pills + 108x36 Window Control Capsule */}
        <div className="flex min-w-[180px] items-center justify-end gap-2.5">
          {/* Movie/Series Detail cross-server search icon (`17`, `26` only — omitted on `person-detail` `24` & `collection-detail` `32`) */}
          {isMediaHeroDetailRoute && !isEntityDetailRoute && (
            <button
              type="button"
              title="搜索其他播放源"
              onClick={() => pushRoute({ kind: "search" })}
              className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.14] hover:text-white transition"
            >
              <Globe className="h-4 w-4" />
            </button>
          )}

          {/* Global Search (`01`, `08`, `17`, `24`, `31`, `32`) */}
          {!isSearchRoute && !isSettingsRoute && (
            <button
              type="button"
              title="搜索"
              onClick={() => pushRoute({ kind: "search" })}
              className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.14] hover:text-white transition"
            >
              <Search className="h-4 w-4" />
            </button>
          )}

          {/* Home-only Tools (`01_home.png`: Refresh, Downloads, Settings) */}
          {isHomeRoute && (
            <>
              <button
                type="button"
                title="刷新"
                onClick={handleTriggerRefresh}
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.14] hover:text-white transition"
              >
                <RefreshCw className={cn("h-4 w-4", spinning && "animate-spin")} />
              </button>

              <button
                type="button"
                title="下载列表"
                onClick={() => setDownloadsOpen(true)}
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.14] hover:text-white transition"
              >
                <Download className="h-4 w-4" />
              </button>

              <button
                type="button"
                title="设置"
                onClick={() => openSettings("general")}
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.14] hover:text-white transition"
              >
                <Settings className="h-4 w-4" />
              </button>
            </>
          )}

          {/* Frameless Window Control Capsule (`108x36px` `[— ❐ ✕]`) */}
          <div className="glass-pill grid h-9 w-[108px] shrink-0 grid-cols-3 overflow-hidden rounded-full">
            <button
              type="button"
              onClick={handleMinimize}
              title="最小化"
              className="flex h-full w-full items-center justify-center text-white/80 hover:bg-white/[0.12] hover:text-white transition"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              title="最大化 / 还原"
              className="flex h-full w-full items-center justify-center text-white/80 hover:bg-white/[0.12] hover:text-white transition"
            >
              <Copy className="h-3 w-3 rotate-90" />
            </button>
            <button
              type="button"
              onClick={() => void handleClose()}
              title={settings.general.minimizeToTray ? "最小化到系统托盘" : "关闭"}
              className="flex h-full w-full items-center justify-center text-white/80 hover:bg-[#FF5A5F] hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Keep Settings 2-pane flex layout cleanly below the 64px fixed AppBar */}
      {isSettingsRoute && <div className="h-16 w-full shrink-0" aria-hidden="true" />}

      {/* Lightweight Downloads Modal (`35_downloads_dialog.png`) */}
      {downloadsOpen && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDownloadsOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] px-6"
        >
          <div className="flex h-[520px] w-[820px] max-w-full flex-col rounded-[20px] border border-white/[0.12] bg-[#141920] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
            <div className="relative flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-[#F5F7FA]">下载列表</h2>

              <div className="inline-flex h-[36px] items-center rounded-full border border-white/[0.12] bg-[#0B1118]/70 p-[3px]">
                <button
                  type="button"
                  onClick={() => setDownloadTab("active")}
                  className={cn(
                    "h-[28px] rounded-full px-5 text-xs font-medium transition",
                    downloadTab === "active"
                      ? "bg-[#434A54] text-white"
                      : "text-white/65 hover:text-white",
                  )}
                >
                  下载中
                </button>
                <button
                  type="button"
                  onClick={() => setDownloadTab("done")}
                  className={cn(
                    "h-[28px] rounded-full px-5 text-xs font-medium transition",
                    downloadTab === "done"
                      ? "bg-[#434A54] text-white"
                      : "text-white/65 hover:text-white",
                  )}
                >
                  已完成
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDownloadsOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/75 hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <div className="text-[18px] font-bold text-[#F5F7FA]">暂无下载任务</div>
              <p className="mt-1.5 text-xs text-white/50">
                当前采用 Emby 直连流式播放，无需离线缓存即可通过 mpv 硬解播放
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
