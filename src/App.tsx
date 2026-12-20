import React, { useEffect, useState } from "react";
import { AppTitleBar } from "@/components/shell/AppTitleBar";
import { AddServerDialog } from "@/components/shell/AddServerDialog";
import { HomePage } from "@/pages/Home/HomePage";
import { LibraryPage } from "@/pages/Library/LibraryPage";
import { SearchPage } from "@/pages/Search/SearchPage";
import { MovieDetailPage } from "@/pages/Detail/MovieDetailPage";
import { SeriesDetailPage } from "@/pages/Detail/SeriesDetailPage";
import { PersonDetailPage } from "@/pages/Person/PersonDetailPage";
import { CollectionsPage } from "@/pages/Collections/CollectionsPage";
import { CollectionDetailPage } from "@/pages/Collections/CollectionDetailPage";
import { SettingsPage } from "@/pages/Settings/SettingsPage";
import { PlayerOsdView } from "@/pages/Player/PlayerOsdView";
import { MobileVideoPlayer } from "@/pages/Player/MobileVideoPlayer";
import { mobilePlayerBus, type MobilePlayerSession } from "@/lib/mobilePlayerBus";
import { applyAppLanguage } from "@/lib/i18n";
import { AppStoreProvider, useAppStore } from "@/stores/AppStore";

const isDedicatedPlayerWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("window") === "player";

const MainShell: React.FC = () => {
  const {
    currentRoute,
    refreshServers,
    settings,
    activePlayerSession,
    setActivePlayerSession,
  } = useAppStore();

  const [mobileSession, setMobileSession] = useState<MobilePlayerSession | null>(() =>
    mobilePlayerBus.getSession(),
  );

  useEffect(() => {
    return mobilePlayerBus.subscribe(setMobileSession);
  }, []);

  const isEmbeddedPlayerActive = Boolean(
    mobileSession || (activePlayerSession && activePlayerSession.playerMode === "embedded_osd"),
  );

  useEffect(() => {
    applyAppLanguage(settings.general.language);
  }, [settings.general.language]);

  useEffect(() => {
    if (isDedicatedPlayerWindow) {
      document.documentElement.classList.add("player-osd-transparent");
    }
    return () => {
      document.documentElement.classList.remove("player-osd-transparent");
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDedicatedPlayerWindow || isEmbeddedPlayerActive) {
      root.setAttribute("data-theme", "dark");
      return;
    }

    const mode = settings.general.themeMode;
    if (mode === "light" || mode === "dark") {
      root.setAttribute("data-theme", mode);
      return;
    }

    const mql = window.matchMedia("(prefers-color-scheme: light)");
    const applySystemTheme = (matchesLight: boolean) => {
      root.setAttribute("data-theme", matchesLight ? "light" : "dark");
    };
    applySystemTheme(mql.matches);

    const onChange = (event: MediaQueryListEvent) => {
      applySystemTheme(event.matches);
    };
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [settings.general.themeMode, isEmbeddedPlayerActive]);

  if (isDedicatedPlayerWindow) {
    return <PlayerOsdView />;
  }

  if (mobileSession) {
    return (
      <MobileVideoPlayer
        session={mobileSession}
        onExit={() => {
          mobilePlayerBus.close();
          setActivePlayerSession(null);
        }}
      />
    );
  }

  if (activePlayerSession && activePlayerSession.playerMode === "embedded_osd") {
    return (
      <div className="h-screen w-screen bg-black">
        <PlayerOsdView
          session={activePlayerSession}
          onExit={() => setActivePlayerSession(null)}
        />
      </div>
    );
  }

  const renderRoute = () => {
    switch (currentRoute.kind) {
      case "home":
        return <HomePage topTab={currentRoute.topTab} />;
      case "library":
        return (
          <LibraryPage
            libraryId={currentRoute.libraryId}
            libraryName={currentRoute.libraryName}
            collectionType={currentRoute.collectionType}
            initialSubTab={currentRoute.subTab}
          />
        );
      case "search":
        return <SearchPage initialKeyword={currentRoute.initialKeyword} />;
      case "movie-detail":
        return <MovieDetailPage itemId={currentRoute.itemId} />;
      case "series-detail":
        return (
          <SeriesDetailPage
            seriesId={currentRoute.seriesId}
            initialSeasonId={currentRoute.initialSeasonId}
            initialEpisodeId={currentRoute.initialEpisodeId}
          />
        );
      case "person-detail":
        return (
          <PersonDetailPage
            personId={currentRoute.personId}
            personName={currentRoute.personName}
          />
        );
      case "collections":
        return (
          <CollectionsPage
            parentId={currentRoute.parentId}
            title={currentRoute.title}
          />
        );
      case "collection-detail":
        return (
          <CollectionDetailPage
            collectionId={currentRoute.collectionId}
            title={currentRoute.title ?? currentRoute.collectionName}
          />
        );
      case "settings":
        return <SettingsPage initialSection={currentRoute.section} />;
      default:
        return <HomePage />;
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] transition-colors duration-200">
      <AppTitleBar onRefresh={() => void refreshServers()} />
      <div className="no-scrollbar relative flex-1 overflow-y-auto">{renderRoute()}</div>
      <AddServerDialog />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AppStoreProvider>
      <MainShell />
    </AppStoreProvider>
  );
};

export default App;
