import { useCallback, useEffect, useState } from "react";

/**
 * Lightweight UI event helpers between `AppTitleBar` and browse/collection pages
 * without touching frozen `App.tsx` or `AppStore.tsx`.
 */

const BROWSE_REFRESH_EVENT = "emby-ui:browse-refresh";
const HOME_AGGREGATE_EVENT = "emby-ui:home-aggregate";
const COLLECTIONS_TAB_EVENT = "emby-ui:collections-tab";

export type CollectionsTabKey = "boxsets" | "favorites";

let aggregateActive = false;
let currentCollectionsTab: CollectionsTabKey = "boxsets";

export function emitBrowseRefresh(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(BROWSE_REFRESH_EVENT));
  }
}

export function onBrowseRefresh(handler: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const listener = () => handler();
  window.addEventListener(BROWSE_REFRESH_EVENT, listener);
  return () => window.removeEventListener(BROWSE_REFRESH_EVENT, listener);
}

export function getHomeAggregateMode(): boolean {
  return aggregateActive;
}

export function setHomeAggregateMode(active: boolean): void {
  aggregateActive = active;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<boolean>(HOME_AGGREGATE_EVENT, { detail: active }));
  }
}

export function onHomeAggregateChange(handler: (active: boolean) => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const listener = (e: Event) => {
    handler(Boolean((e as CustomEvent<boolean>).detail));
  };
  window.addEventListener(HOME_AGGREGATE_EVENT, listener);
  return () => window.removeEventListener(HOME_AGGREGATE_EVENT, listener);
}

type WindowWithCollectionsTab = Window & {
  __embyCollectionsTab?: CollectionsTabKey;
};

export function getCollectionsTab(): CollectionsTabKey {
  if (typeof window !== "undefined") {
    const winTab = (window as unknown as WindowWithCollectionsTab).__embyCollectionsTab;
    if (winTab === "boxsets" || winTab === "favorites") {
      return winTab;
    }
  }
  return currentCollectionsTab;
}

export function setCollectionsTab(tab: CollectionsTabKey): void {
  currentCollectionsTab = tab;
  if (typeof window !== "undefined") {
    (window as unknown as WindowWithCollectionsTab).__embyCollectionsTab = tab;
    window.dispatchEvent(
      new CustomEvent<CollectionsTabKey>(COLLECTIONS_TAB_EVENT, { detail: tab }),
    );
  }
}

export function onCollectionsTabChange(
  handler: (tab: CollectionsTabKey) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const listener = (e: Event) => {
    const next = (e as CustomEvent<CollectionsTabKey>).detail;
    if (next === "boxsets" || next === "favorites") {
      handler(next);
    }
  };
  window.addEventListener(COLLECTIONS_TAB_EVENT, listener);
  return () => window.removeEventListener(COLLECTIONS_TAB_EVENT, listener);
}

/**
 * Shared hook synchronizing `AppTitleBar`'s 2-tab `[ 合集 | 收藏 ]` segmented capsule
 * with `CollectionsPage` (`31_collections_page.png`).
 */
export function useCollectionsTabBridge(): [
  CollectionsTabKey,
  (next: CollectionsTabKey) => void,
] {
  const [tab, setTabState] = useState<CollectionsTabKey>(getCollectionsTab);

  useEffect(() => {
    return onCollectionsTabChange(setTabState);
  }, []);

  const updateTab = useCallback((next: CollectionsTabKey) => {
    setCollectionsTab(next);
  }, []);

  return [tab, updateTab];
}

/**
 * Formats an ISO timestamp into relative Chinese text (`36_user_server_panel.png`: "今天看过", "昨天看过", etc.)
 */
export function formatLastWatchedRelative(iso?: string): string {
  if (!iso) return "今天看过";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "今天看过";

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return "今天看过";

  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  if (diffDays === 1) return "昨天看过";
  if (diffDays < 30) return `${diffDays}天前看过`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}个月前看过`;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}
