import type { EmbyItem, EmbyServerAccount } from "@/types";

export type EmbyImageKind = "Primary" | "Backdrop" | "Logo" | "Thumb" | "Banner";

export interface EmbyImageOptions {
  tag?: string;
  index?: number;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
}

/**
 * Synchronous Emby image URL builder so poster grids & backdrops render immediately without IPC round-trips.
 */
export function buildEmbyImageUrl(
  server: Pick<EmbyServerAccount, "serverUrl" | "accessToken"> | null | undefined,
  itemId: string | undefined,
  kind: EmbyImageKind = "Primary",
  options: EmbyImageOptions = {},
): string | undefined {
  if (!server?.serverUrl || !itemId) {
    return undefined;
  }

  const base = server.serverUrl.replace(/\/+$/, "");
  const indexSegment =
    kind === "Backdrop" && typeof options.index === "number" ? `/${options.index}` : "";
  const params = new URLSearchParams();

  if (options.tag) params.set("tag", options.tag);
  if (options.maxWidth) params.set("maxWidth", String(options.maxWidth));
  if (options.maxHeight) params.set("maxHeight", String(options.maxHeight));
  params.set("quality", String(options.quality ?? 90));
  if (server.accessToken) params.set("api_key", server.accessToken);

  return `${base}/Items/${encodeURIComponent(itemId)}/Images/${kind}${indexSegment}?${params.toString()}`;
}

export function resolvePosterUrl(
  server: Pick<EmbyServerAccount, "serverUrl" | "accessToken"> | null | undefined,
  item: EmbyItem,
  maxWidth = 360,
): string | undefined {
  if (item.imageTags.primary) {
    return buildEmbyImageUrl(server, item.id, "Primary", {
      tag: item.imageTags.primary,
      maxWidth,
    });
  }
  if (item.seriesId && item.seriesPrimaryImageTag) {
    return buildEmbyImageUrl(server, item.seriesId, "Primary", {
      tag: item.seriesPrimaryImageTag,
      maxWidth,
    });
  }
  return undefined;
}

export function resolveBackdropUrl(
  server: Pick<EmbyServerAccount, "serverUrl" | "accessToken"> | null | undefined,
  item: EmbyItem,
  maxWidth = 1920,
): string | undefined {
  if (item.backdropImageTags.length > 0) {
    return buildEmbyImageUrl(server, item.id, "Backdrop", {
      tag: item.backdropImageTags[0],
      index: 0,
      maxWidth,
    });
  }
  if (
    item.parentBackdropItemId &&
    item.parentBackdropImageTags &&
    item.parentBackdropImageTags.length > 0
  ) {
    return buildEmbyImageUrl(server, item.parentBackdropItemId, "Backdrop", {
      tag: item.parentBackdropImageTags[0],
      index: 0,
      maxWidth,
    });
  }
  if (item.imageTags.thumb) {
    return buildEmbyImageUrl(server, item.id, "Thumb", {
      tag: item.imageTags.thumb,
      maxWidth,
    });
  }
  return undefined;
}

export function resolveLogoUrl(
  server: Pick<EmbyServerAccount, "serverUrl" | "accessToken"> | null | undefined,
  item: EmbyItem,
  maxWidth = 640,
): string | undefined {
  if (item.imageTags.logo) {
    return buildEmbyImageUrl(server, item.id, "Logo", {
      tag: item.imageTags.logo,
      maxWidth,
    });
  }
  if (item.parentLogoItemId && item.parentLogoImageTag) {
    return buildEmbyImageUrl(server, item.parentLogoItemId, "Logo", {
      tag: item.parentLogoImageTag,
      maxWidth,
    });
  }
  return undefined;
}
