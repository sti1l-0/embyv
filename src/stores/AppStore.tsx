import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { configApi, embyApi } from "@/services";
import {
  DEFAULT_APP_SETTINGS,
  type AppRoute,
  type AppSettings,
  type EmbyServerAccount,
  type MpvSessionInfo,
  type SettingsSectionKey,
} from "@/types";

interface AppStoreValue {
  /** Stack-based route history; top of stack is current route */
  routeStack: AppRoute[];
  currentRoute: AppRoute;
  canGoBack: boolean;
  pushRoute: (route: AppRoute) => void;
  replaceRoute: (route: AppRoute) => void;
  popRoute: () => void;
  openSettings: (section?: SettingsSectionKey) => void;

  /** Active Emby server & saved server accounts */
  servers: EmbyServerAccount[];
  activeServer: EmbyServerAccount | null;
  serversLoading: boolean;
  refreshServers: () => Promise<void>;
  setActiveServerState: (server: EmbyServerAccount | null, list?: EmbyServerAccount[]) => void;

  /** Persistent application settings */
  settings: AppSettings;
  updateSettings: (next: AppSettings) => Promise<AppSettings>;

  /** Active embedded OSD session (when `embedded_osd` renders inside window) */
  activePlayerSession: MpvSessionInfo | null;
  setActivePlayerSession: (session: MpvSessionInfo | null) => void;

  /** Global Add-Server dialog visibility */
  isAddServerOpen: boolean;
  setAddServerOpen: (open: boolean) => void;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [routeStack, setRouteStack] = useState<AppRoute[]>([{ kind: "home", topTab: "home" }]);
  const [servers, setServers] = useState<EmbyServerAccount[]>([]);
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [serversLoading, setServersLoading] = useState<boolean>(true);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [activePlayerSession, setActivePlayerSession] = useState<MpvSessionInfo | null>(null);
  const [isAddServerOpen, setAddServerOpen] = useState<boolean>(false);

  const refreshServers = useCallback(async () => {
    setServersLoading(true);
    try {
      const snap = await embyApi.getServers();
      setServers(snap.servers);
      setActiveServerId(snap.activeServerId);
    } catch {
      // Safe fallback when running in pure Vite browser preview outside Tauri
    } finally {
      setServersLoading(false);
    }
  }, []);

  useEffect(() => {
    void configApi
      .getSettings()
      .then((loaded) => setSettings(loaded))
      .catch(() => undefined);
    void refreshServers();

    // Cross-window live settings sync (keeps `player-osd` WebviewWindow synced with `main` Settings)
    let unlistenSettings: (() => void) | null = null;
    void configApi
      .onSettingsUpdated((synced) => {
        setSettings(synced);
      })
      .then((fn) => {
        unlistenSettings = fn;
      })
      .catch(() => undefined);

    return () => {
      unlistenSettings?.();
    };
  }, [refreshServers]);

  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) ?? servers[0] ?? null,
    [servers, activeServerId],
  );

  const pushRoute = useCallback((route: AppRoute) => {
    setRouteStack((prev) => [...prev, route]);
  }, []);

  const replaceRoute = useCallback((route: AppRoute) => {
    setRouteStack((prev) => [...prev.slice(0, -1), route]);
  }, []);

  const popRoute = useCallback(() => {
    setRouteStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const openSettings = useCallback((section: SettingsSectionKey = "general") => {
    setRouteStack((prev) => {
      const current = prev[prev.length - 1];
      if (current.kind === "settings") {
        return [...prev.slice(0, -1), { kind: "settings", section }];
      }
      return [...prev, { kind: "settings", section }];
    });
  }, []);

  const setActiveServerState = useCallback(
    (server: EmbyServerAccount | null, list?: EmbyServerAccount[]) => {
      if (list) {
        setServers(list);
      } else if (server) {
        setServers((prev) => {
          const exists = prev.some((item) => item.id === server.id);
          return exists ? prev.map((item) => (item.id === server.id ? server : item)) : [...prev, server];
        });
      }
      setActiveServerId(server?.id ?? null);
      // Reset stack to Home on server switch (`01_功能设计说明.md` N-5)
      setRouteStack([{ kind: "home", topTab: "home" }]);
    },
    [],
  );

  const updateSettings = useCallback(async (next: AppSettings) => {
    setSettings(next);
    try {
      const saved = await configApi.saveSettings(next);
      setSettings(saved);
      return saved;
    } catch {
      return next;
    }
  }, []);

  const value = useMemo<AppStoreValue>(
    () => ({
      routeStack,
      currentRoute: routeStack[routeStack.length - 1],
      canGoBack: routeStack.length > 1,
      pushRoute,
      replaceRoute,
      popRoute,
      openSettings,
      servers,
      activeServer,
      serversLoading,
      refreshServers,
      setActiveServerState,
      settings,
      updateSettings,
      activePlayerSession,
      setActivePlayerSession,
      isAddServerOpen,
      setAddServerOpen,
    }),
    [
      routeStack,
      pushRoute,
      replaceRoute,
      popRoute,
      openSettings,
      servers,
      activeServer,
      serversLoading,
      refreshServers,
      setActiveServerState,
      settings,
      updateSettings,
      activePlayerSession,
      isAddServerOpen,
    ],
  );

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
};

export function useAppStore(): AppStoreValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error("useAppStore must be used inside <AppStoreProvider>");
  }
  return ctx;
}
