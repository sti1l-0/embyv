/**
 * Stack-based navigation routes (`01_功能设计说明.md` §2.2 + Iteration 2 extensions)
 */

import type { EmbyCollectionType } from "./emby";

export type TopTabKey = "home" | "favorites";

export type LibrarySubTab =
  | "all"
  | "resume"
  | "favorites"
  | "genres"
  | "tags"
  | "collections"
  | "folders";

export type SettingsSectionKey =
  | "general"
  | "library"
  | "network"
  | "interaction"
  | "playback"
  | "cache"
  | "subtitle"
  | "danmaku"
  | "external_player"
  | "shortcuts"
  | "about";

export type AppRoute =
  | { kind: "home"; topTab?: TopTabKey }
  | {
      kind: "library";
      libraryId: string;
      libraryName: string;
      collectionType: EmbyCollectionType;
      subTab?: LibrarySubTab;
    }
  | { kind: "movie-detail"; itemId: string }
  | { kind: "series-detail"; seriesId: string; initialSeasonId?: string; initialEpisodeId?: string }
  | { kind: "person-detail"; personId: string; personName?: string }
  | { kind: "collections"; parentId?: string; title?: string }
  | { kind: "collection-detail"; collectionId: string; title?: string; collectionName?: string }
  | { kind: "search"; initialKeyword?: string }
  | { kind: "settings"; section?: SettingsSectionKey };

export interface AppIpcError {
  code: string;
  message: string;
}
