import { invoke } from "@tauri-apps/api/core";
import type {
  EmbyFilterTag,
  EmbyItem,
  EmbyItemType,
  EmbyItemsQuery,
  EmbyItemsResult,
  EmbyLibraryView,
  EmbyLoginRequest,
  EmbySearchQuery,
  EmbyServerAccount,
  EmbySortBy,
  EmbySortOrder,
  EmbyUserData,
  MediaSegmentsResult,
  PlaybackInfoRequest,
  PlaybackProgressPayload,
  PlaybackStoppedPayload,
  PublicServerInfo,
  ResolvedPlaybackSource,
  ServersSnapshot,
  TrickplayPreviewResult,
} from "@/types";

export const embyApi = {
  pingServer(serverUrl: string, ignoreSsl?: boolean): Promise<PublicServerInfo> {
    return invoke<PublicServerInfo>("emby_ping_server", {
      serverUrl,
      ignoreSsl: ignoreSsl ?? null,
    });
  },

  login(request: EmbyLoginRequest): Promise<EmbyServerAccount> {
    return invoke<EmbyServerAccount>("emby_login", { request });
  },

  getServers(): Promise<ServersSnapshot> {
    return invoke<ServersSnapshot>("emby_get_servers");
  },

  switchServer(serverId: string): Promise<EmbyServerAccount> {
    return invoke<EmbyServerAccount>("emby_switch_server", { serverId });
  },

  removeServer(serverId: string): Promise<ServersSnapshot> {
    return invoke<ServersSnapshot>("emby_remove_server", { serverId });
  },

  getViews(): Promise<EmbyLibraryView[]> {
    return invoke<EmbyLibraryView[]>("emby_get_views");
  },

  getResumeItems(limit = 20, parentId?: string): Promise<EmbyItem[]> {
    return invoke<EmbyItem[]>("emby_get_resume_items", {
      limit,
      parentId: parentId ?? null,
    });
  },

  getLatestItems(
    parentId?: string,
    includeItemTypes?: string,
    limit = 20,
  ): Promise<EmbyItem[]> {
    return invoke<EmbyItem[]>("emby_get_latest_items", {
      parentId: parentId ?? null,
      includeItemTypes: includeItemTypes ?? null,
      limit,
    });
  },

  getItems(query: EmbyItemsQuery): Promise<EmbyItemsResult> {
    return invoke<EmbyItemsResult>("emby_get_items", { query });
  },

  search(query: EmbySearchQuery): Promise<EmbyItemsResult> {
    return invoke<EmbyItemsResult>("emby_search", { query });
  },

  getGenres(parentId?: string, includeItemTypes?: string): Promise<EmbyFilterTag[]> {
    return invoke<EmbyFilterTag[]>("emby_get_genres", {
      parentId: parentId ?? null,
      includeItemTypes: includeItemTypes ?? null,
    });
  },

  getItemDetail(itemId: string): Promise<EmbyItem> {
    return invoke<EmbyItem>("emby_get_item_detail", { itemId });
  },

  getSeasons(seriesId: string): Promise<EmbyItem[]> {
    return invoke<EmbyItem[]>("emby_get_seasons", { seriesId });
  },

  getEpisodes(seriesId: string, seasonId?: string): Promise<EmbyItem[]> {
    return invoke<EmbyItem[]>("emby_get_episodes", {
      seriesId,
      seasonId: seasonId ?? null,
    });
  },

  getPersonItems(
    personId: string,
    includeItemTypes?: EmbyItemType[],
    limit?: number,
  ): Promise<EmbyItemsResult> {
    return invoke<EmbyItemsResult>("emby_get_person_items", {
      personId,
      includeItemTypes: includeItemTypes ?? null,
      limit: limit ?? null,
    });
  },

  getCollections(options?: {
    parentId?: string;
    sortBy?: EmbySortBy;
    sortOrder?: EmbySortOrder;
    startIndex?: number;
    limit?: number;
    isFavorite?: boolean;
  }): Promise<EmbyItemsResult> {
    return invoke<EmbyItemsResult>("emby_get_collections", {
      parentId: options?.parentId ?? null,
      sortBy: options?.sortBy ?? null,
      sortOrder: options?.sortOrder ?? null,
      startIndex: options?.startIndex ?? null,
      limit: options?.limit ?? null,
      isFavorite: options?.isFavorite ?? null,
    });
  },

  getCollectionItems(
    collectionId: string,
    sortBy?: EmbySortBy,
    sortOrder?: EmbySortOrder,
  ): Promise<EmbyItemsResult> {
    return invoke<EmbyItemsResult>("emby_get_collection_items", {
      collectionId,
      sortBy: sortBy ?? null,
      sortOrder: sortOrder ?? null,
    });
  },

  getTrickplayPreview(options: {
    itemId: string;
    mediaSourceId?: string;
    seconds: number;
    width?: number;
  }): Promise<TrickplayPreviewResult> {
    return invoke<TrickplayPreviewResult>("emby_get_trickplay_preview", {
      itemId: options.itemId,
      mediaSourceId: options.mediaSourceId ?? null,
      seconds: options.seconds,
      width: options.width ?? null,
    });
  },

  getMediaSegments(options: {
    itemId: string;
    durationSeconds?: number;
    useOnlineDb?: boolean;
  }): Promise<MediaSegmentsResult> {
    return invoke<MediaSegmentsResult>("emby_get_media_segments", {
      itemId: options.itemId,
      durationSeconds: options.durationSeconds ?? null,
      useOnlineDb: options.useOnlineDb ?? null,
    });
  },

  toggleFavorite(itemId: string, favorite: boolean): Promise<EmbyUserData> {
    return invoke<EmbyUserData>("emby_toggle_favorite", { itemId, favorite });
  },

  togglePlayed(itemId: string, played: boolean): Promise<EmbyUserData> {
    return invoke<EmbyUserData>("emby_toggle_played", { itemId, played });
  },

  getPlaybackInfo(request: PlaybackInfoRequest): Promise<ResolvedPlaybackSource> {
    return invoke<ResolvedPlaybackSource>("emby_get_playback_info", { request });
  },

  reportPlaying(payload: PlaybackProgressPayload): Promise<void> {
    return invoke<void>("emby_report_playing", { payload });
  },

  reportProgress(payload: PlaybackProgressPayload): Promise<void> {
    return invoke<void>("emby_report_progress", { payload });
  },

  reportStopped(payload: PlaybackStoppedPayload): Promise<void> {
    return invoke<void>("emby_report_stopped", { payload });
  },
};
