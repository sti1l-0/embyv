import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal, Plus, Settings, Trash2, Check, RefreshCw } from "lucide-react";
import { embyApi } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import { cn } from "@/lib/format";
import { EmbyBrandIcon } from "./EmbyBrandIcon";
import { formatLastWatchedRelative } from "./browseBridge";

interface ServerPanelPopoverProps {
  onClose: () => void;
}

const MENU_WIDTH = 144;
const MENU_ESTIMATED_HEIGHT = 82;
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;

function computeMenuPosition(
  anchorEl: HTMLElement,
  menuWidth = MENU_WIDTH,
  menuHeight = MENU_ESTIMATED_HEIGHT,
): { top: number; left: number } {
  const rect = anchorEl.getBoundingClientRect();
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - menuWidth - VIEWPORT_MARGIN);
  const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.right - menuWidth, maxLeft));

  let top = rect.bottom + ANCHOR_GAP;
  if (top + menuHeight > window.innerHeight - VIEWPORT_MARGIN) {
    const flippedTop = rect.top - menuHeight - ANCHOR_GAP;
    if (flippedTop >= VIEWPORT_MARGIN) {
      top = flippedTop;
    } else {
      top = Math.max(VIEWPORT_MARGIN, window.innerHeight - menuHeight - VIEWPORT_MARGIN);
    }
  }

  return { top, left };
}

/**
 * Server Account Popover (`36_user_server_panel.png`, `37_server_panel_gear_menu.png`)
 * Anchored directly under the top-left server account pill (`left: 0, top: 44px`).
 */
export const ServerPanelPopover: React.FC<ServerPanelPopoverProps> = ({ onClose }) => {
  const {
    servers,
    activeServer,
    setActiveServerState,
    setAddServerOpen,
    refreshServers,
    openSettings,
  } = useAppStore();

  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const anchorElRef = useRef<HTMLButtonElement | null>(null);

  const [menuServerId, setMenuServerId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [gearOpen, setGearOpen] = useState(false);
  const [hideLastWatched, setHideLastWatched] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const closeServerMenu = useCallback(() => {
    anchorElRef.current = null;
    setMenuServerId(null);
    setMenuPos(null);
  }, []);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const insidePanel = panelRef.current?.contains(target) ?? false;
      const insideMenu = menuRef.current?.contains(target) ?? false;

      if (!insidePanel && !insideMenu) {
        onClose();
        return;
      }

      if (!insideMenu && !anchorElRef.current?.contains(target)) {
        closeServerMenu();
      }
    };
    const timer = window.setTimeout(() => {
      document.addEventListener("mousedown", handleOutside);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", handleOutside);
    };
  }, [onClose, closeServerMenu]);

  useLayoutEffect(() => {
    if (!menuServerId || !anchorElRef.current || !menuRef.current) return;
    const width = menuRef.current.offsetWidth || MENU_WIDTH;
    const height = menuRef.current.offsetHeight || MENU_ESTIMATED_HEIGHT;
    setMenuPos(computeMenuPosition(anchorElRef.current, width, height));
  }, [menuServerId]);

  useEffect(() => {
    if (!menuServerId) return;

    const handleResize = () => {
      const anchor = anchorElRef.current;
      if (!anchor || !anchor.isConnected) {
        closeServerMenu();
        return;
      }
      const width = menuRef.current?.offsetWidth || MENU_WIDTH;
      const height = menuRef.current?.offsetHeight || MENU_ESTIMATED_HEIGHT;
      setMenuPos(computeMenuPosition(anchor, width, height));
    };

    const handleScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
        return;
      }
      closeServerMenu();
    };

    const listEl = listRef.current;
    listEl?.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    return () => {
      listEl?.removeEventListener("scroll", handleScroll);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
    };
  }, [menuServerId, closeServerMenu]);

  const handleSelect = async (serverId: string) => {
    if (activeServer?.id === serverId) {
      onClose();
      return;
    }
    setSwitchingId(serverId);
    try {
      const switched = await embyApi.switchServer(serverId);
      setActiveServerState(switched);
      onClose();
    } catch {
      onClose();
    } finally {
      setSwitchingId(null);
    }
  };

  const handleRemove = async (e: React.MouseEvent, serverId: string) => {
    e.stopPropagation();
    closeServerMenu();
    try {
      const snap = await embyApi.removeServer(serverId);
      const nextActive =
        snap.servers.find((s) => s.id === snap.activeServerId) ?? snap.servers[0] ?? null;
      setActiveServerState(nextActive, snap.servers);
    } catch {
      await refreshServers();
    }
  };

  const activeMenuServer = menuServerId
    ? (servers.find((s) => s.id === menuServerId) ?? null)
    : null;

  return (
    <div
      ref={panelRef}
      className="glass-popover absolute left-0 top-[44px] z-50 w-[272px] rounded-[16px] p-3.5 text-[#F5F7FA]"
    >
      {/* Header (`36_user_server_panel.png`: "服务器" + circular gear button) */}
      <div className="relative flex h-8 items-center justify-between px-1">
        <span className="text-[16px] font-bold tracking-tight text-[#F5F7FA]">服务器</span>
        <button
          type="button"
          title="服务器列表选项"
          onClick={() => {
            closeServerMenu();
            setGearOpen((prev) => !prev);
          }}
          className="flex h-[30px] w-[30px] items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-white/80 hover:bg-white/[0.10] hover:text-white transition"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        {gearOpen && (
          <div className="glass-popover absolute right-0 top-9 z-50 w-48 rounded-[14px] p-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setHideLastWatched((v) => !v);
                setGearOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.10]"
            >
              <span>隐藏上次观看日期</span>
              {hideLastWatched && <Check className="h-3.5 w-3.5 text-white" />}
            </button>
            <button
              type="button"
              onClick={() => {
                void refreshServers();
                setGearOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.10]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-white/65" />
              <span>刷新服务器状态</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setGearOpen(false);
                onClose();
                openSettings("network");
              }}
              className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.10]"
            >
              <span>网络与 SSL 设置</span>
            </button>
          </div>
        )}
      </div>

      <div className="my-2.5 -mx-3.5 h-px bg-white/[0.08]" />

      {/* Server List */}
      <div ref={listRef} className="flex max-h-[268px] flex-col gap-1.5 overflow-y-auto">
        {servers.length === 0 ? (
          <div className="py-5 text-center text-xs text-white/55">
            暂未配置 Emby 服务器
          </div>
        ) : (
          servers.map((srv) => {
            const isCurrent = activeServer?.id === srv.id;

            return (
              <div
                key={srv.id}
                onClick={() => void handleSelect(srv.id)}
                className={cn(
                  "group relative flex h-[54px] cursor-pointer items-center justify-between rounded-[12px] px-3 transition",
                  isCurrent
                    ? "bg-white/[0.11]"
                    : "hover:bg-white/[0.06]",
                  switchingId === srv.id && "opacity-60",
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <EmbyBrandIcon size="lg" />
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-medium leading-tight text-[#F5F7FA]">
                      {srv.displayName}
                    </div>
                    {!hideLastWatched && (
                      <div className="mt-0.5 truncate text-[11.5px] text-white/55">
                        {formatLastWatchedRelative(srv.lastWatchedAt ?? srv.lastConnectedAt)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="relative shrink-0">
                  <button
                    type="button"
                    title="更多操作"
                    onClick={(e) => {
                      e.stopPropagation();
                      const btn = e.currentTarget;
                      if (menuServerId === srv.id) {
                        closeServerMenu();
                      } else {
                        setGearOpen(false);
                        anchorElRef.current = btn;
                        setMenuServerId(srv.id);
                        setMenuPos(computeMenuPosition(btn));
                      }
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/[0.10] hover:text-white transition"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="my-2.5 -mx-3.5 h-px bg-white/[0.08]" />

      {/* Solid 1px Capsule "+ 添加服务器" (`36_user_server_panel.png`) */}
      <button
        type="button"
        onClick={() => {
          onClose();
          setAddServerOpen(true);
        }}
        className="flex h-[38px] w-full items-center justify-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.04] text-[13px] font-medium text-[#F5F7FA] hover:border-white/[0.26] hover:bg-white/[0.09] transition"
      >
        <Plus className="h-4 w-4 stroke-[2]" />
        <span>添加服务器</span>
      </button>

      {activeMenuServer &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              top: menuPos.top,
              left: menuPos.left,
            }}
            className="glass-popover fixed z-[100] w-36 rounded-[12px] p-1 text-xs text-[#F5F7FA]"
          >
            <div className="truncate px-2.5 py-1.5 text-[11px] text-white/45 border-b border-white/[0.06]">
              {activeMenuServer.username}
            </div>
            <button
              type="button"
              onClick={(e) => void handleRemove(e, activeMenuServer.id)}
              className="mt-0.5 flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[#FF5A5F] hover:bg-[#FF5A5F]/15 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>删除服务器</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
};
