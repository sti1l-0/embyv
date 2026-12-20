/**
 * Shared Emby domain & IPC contracts (`src/types/emby.ts`)
 * Mirrors Rust DTOs in `src-tauri/src/emby/models.rs` (`#[serde(rename_all = "camelCase")]`).
 */

/** Emby represents time in 100-nanosecond ticks (1 second = 10,000,000 ticks). */
export const EMBY_TICKS_PER_SECOND = 10_000_000;

export type ServerProtocol = "emby" | "jellyfin" | "fnos";

export interface PublicServerInfo {
  id: string;
  serverName: string;
  version: string;
  localAddress?: string;
  operatingSystem?: string;
}

export interface EmbyLoginRequest {
  protocol: ServerProtocol;
  displayName?: string;
  /** Hostname, IP, or full base URL (e.g. `192.168.1.10` or `https://emby.example.com`) */
  host: string;
  port?: number | null;
  basePath?: string;
  useHttps?: boolean;
  username: string;
  password?: string;
  ignoreSsl?: boolean;
}

export interface EmbyServerAccount {
  id: string;
  serverSystemId: string;
  protocol: ServerProtocol;
  displayName: string;
  /** Normalized base URL without trailing slash (e.g. `http://192.168.1.10:8096`) */
  serverUrl: string;
  username: string;
  userId: string;
  accessToken: string;
  deviceId: string;
  primaryImageTag?: string;
  lastConnectedAt?: string;
  lastWatchedAt?: string;
  isPrivate: boolean;
  online: boolean;
}

export interface ServersSnapshot {
  activeServerId: string | null;
  servers: EmbyServerAccount[];
}

export type EmbyCollectionType =
  | "movies"
  | "tvshows"
  | "boxsets"
  | "music"
  | "homevideos"
  | "playlists"
  | "mixed"
  | (string & {});

export interface EmbyPosterPreview {
  itemId: string;
  imageTag: string;
}

export interface EmbyLibraryView {
  id: string;
  serverId: string;
  name: string;
  collectionType: EmbyCollectionType;
  primaryImageTag?: string;
  backdropImageTag?: string;
  childCount?: number;
  /** Optional up to 4 item posters for the 2x2 Home library card collage (`01_home.png`) */
  previewPosters: EmbyPosterPreview[];
}

export type EmbyItemType =
  | "Movie"
  | "Series"
  | "Season"
  | "Episode"
  | "BoxSet"
  | "Person"
  | "Folder"
  | "Video";

export interface EmbyUserData {
  playbackPositionTicks: number;
  playCount: number;
  isFavorite: boolean;
  played: boolean;
  playedPercentage?: number;
  unplayedItemCount?: number;
  lastPlayedDate?: string;
}

export interface EmbyChapter {
  startPositionTicks: number;
  name: string;
  imageTag?: string;
  markerType?: "Chapter" | "IntroStart" | "IntroEnd" | "CreditsStart" | string;
}

export type EmbyStreamType = "Video" | "Audio" | "Subtitle" | "EmbeddedImage";

export interface EmbyMediaStream {
  index: number;
  type: EmbyStreamType;
  codec?: string;
  profile?: string;
  language?: string;
  displayLanguage?: string;
  displayTitle?: string;
  title?: string;
  isDefault: boolean;
  isForced: boolean;
  isExternal: boolean;
  deliveryUrl?: string;

  // Video fields (for Detail tech line & Media Info cards in `20_movie_detail_media_info.png`)
  bitRate?: number;
  videoRange?: string;
  bitDepth?: number;
  pixelFormat?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  averageFrameRate?: number;
  realFrameRate?: number;
  colorSpace?: string;
  colorTransfer?: string;
  colorPrimaries?: string;

  // Audio fields
  channels?: number;
  channelLayout?: string;
  sampleRate?: number;

  // Subtitle fields
  isTextSubtitleStream?: boolean;
  supportsExternalStream?: boolean;
}

export interface EmbyMediaSource {
  id: string;
  name: string;
  path?: string;
  protocol?: string;
  container?: string;
  size?: number;
  bitrate?: number;
  runTimeTicks?: number;
  supportsDirectPlay: boolean;
  supportsDirectStream: boolean;
  supportsTranscoding: boolean;
  directStreamUrl?: string;
  transcodingUrl?: string;
  defaultAudioStreamIndex?: number;
  defaultSubtitleStreamIndex?: number;
  mediaStreams: EmbyMediaStream[];
}

export interface EmbyPersonRole {
  id: string;
  name: string;
  role?: string;
  type?: string;
  primaryImageTag?: string;
}

export interface EmbyImageTags {
  primary?: string;
  logo?: string;
  thumb?: string;
  banner?: string;
  art?: string;
  disc?: string;
}

export interface EmbyExternalUrl {
  name: string;
  url: string;
}

export interface EmbyItem {
  id: string;
  serverId: string;
  name: string;
  originalTitle?: string;
  sortName?: string;
  type: EmbyItemType;
  parentId?: string;
  seriesId?: string;
  seriesName?: string;
  seasonId?: string;
  seasonName?: string;
  /** Episode number (for Episode) or Season number (for Season) */
  indexNumber?: number;
  /** Season number when `type === "Episode"` */
  parentIndexNumber?: number;
  productionYear?: number;
  endDate?: string;
  premiereDate?: string;
  communityRating?: number;
  criticRating?: number;
  officialRating?: string;
  overview?: string;
  taglines: string[];
  genres: string[];
  tags: string[];
  studios: string[];
  runTimeTicks?: number;
  size?: number;
  bitrate?: number;
  container?: string;
  width?: number;
  height?: number;
  /** Number of seasons (for Series) or child items (for BoxSet/Folder) */
  childCount?: number;
  /** Total episode count (for Series badge in `16_tvshows_library_grid.png`) */
  recursiveItemCount?: number;
  imageTags: EmbyImageTags;
  backdropImageTags: string[];
  parentBackdropItemId?: string;
  parentBackdropImageTags: string[];
  parentLogoItemId?: string;
  parentLogoImageTag?: string;
  seriesPrimaryImageTag?: string;
  userData: EmbyUserData;
  mediaSources: EmbyMediaSource[];
  people: EmbyPersonRole[];
  chapters: EmbyChapter[];
  providerIds: Record<string, string>;
  externalUrls: EmbyExternalUrl[];
}

/** 12 sort modes matching `13_movies_sort_dropdown.png` */
export type EmbySortBy =
  | "DateCreated"
  | "SortName"
  | "CommunityRating"
  | "CriticRating"
  | "ProductionYear"
  | "PremiereDate"
  | "OfficialRating"
  | "DatePlayed"
  | "Runtime"
  | "Bitrate"
  | "Size"
  | "Random";

export type EmbySortOrder = "Ascending" | "Descending";

export interface EmbyItemsQuery {
  parentId?: string;
  includeItemTypes?: EmbyItemType[];
  sortBy?: EmbySortBy;
  sortOrder?: EmbySortOrder;
  startIndex?: number;
  limit?: number;
  recursive?: boolean;
  searchTerm?: string;
  isFavorite?: boolean;
  isPlayed?: boolean;
  isResumable?: boolean;
  genres?: string[];
  tags?: string[];
  years?: number[];
  studios?: string[];
  officialRatings?: string[];
}

export interface EmbyItemsResult {
  items: EmbyItem[];
  totalRecordCount: number;
  startIndex: number;
}

export interface EmbySearchQuery {
  keyword: string;
  includeItemTypes?: EmbyItemType[];
  parentId?: string;
  limit?: number;
}

export interface EmbyFilterTag {
  id: string;
  name: string;
  itemCount?: number;
  previewPosters?: EmbyPosterPreview[];
}

export type EmbyPlayMethod = "DirectPlay" | "DirectStream" | "Transcode";

export interface PlaybackInfoRequest {
  itemId: string;
  mediaSourceId?: string;
  audioStreamIndex?: number | null;
  subtitleStreamIndex?: number | null;
  startTimeTicks?: number;
  maxStreamingBitrate?: number;
  forceDirectPlay?: boolean;
}

export interface ExternalSubtitleTrack {
  streamIndex: number;
  title: string;
  language?: string;
  codec?: string;
  url: string;
  isForced: boolean;
}

export interface ResolvedPlaybackSource {
  itemId: string;
  playSessionId: string;
  mediaSource: EmbyMediaSource;
  streamUrl: string;
  deliveryMethod: EmbyPlayMethod;
  requestHeaders: Record<string, string>;
  externalSubtitles: ExternalSubtitleTrack[];
}

export type EmbyProgressEventName =
  | "TimeUpdate"
  | "Pause"
  | "Unpause"
  | "VolumeChange"
  | "AudioTrackChange"
  | "SubtitleTrackChange";

export interface PlaybackProgressPayload {
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  positionTicks: number;
  isPaused: boolean;
  isMuted: boolean;
  volumeLevel?: number;
  audioStreamIndex?: number | null;
  subtitleStreamIndex?: number | null;
  playMethod?: EmbyPlayMethod;
  eventName?: EmbyProgressEventName;
}

export interface PlaybackStoppedPayload {
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  positionTicks: number;
}

export type TrickplayPreviewKind = "sprite" | "image" | "none";

export interface TrickplayPreviewResult {
  kind: TrickplayPreviewKind;
  imageUrl?: string;
  dataUri?: string;
  spriteX?: number;
  spriteY?: number;
  spriteWidth?: number;
  spriteHeight?: number;
  chapterName?: string;
}

export type MediaSegmentKind = "intro" | "outro" | "recap" | "preview";

export type MediaSegmentSource =
  | "embyMarker"
  | "jellyfinApi"
  | "chapterName"
  | "introDb"
  | "aniSkip";

export interface MediaSegment {
  kind: MediaSegmentKind;
  startSeconds: number;
  endSeconds: number;
  source: MediaSegmentSource;
  label: string;
}

export interface MediaSegmentsResult {
  itemId: string;
  segments: MediaSegment[];
}

