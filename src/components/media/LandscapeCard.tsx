import React, { useState } from "react";
import { Check, Clapperboard, Film, Folder, Tag } from "lucide-react";
import { buildEmbyImageUrl, resolveBackdropUrl, resolvePosterUrl } from "@/services";
import { cn } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyFilterTag, EmbyItem, EmbyServerAccount } from "@/types";

/**
 * 16:9 Landscape Card for 6-Column Library List View (`15_movies_list_view.png`)
 */
export const LandscapeCard: React.FC<{
  item: EmbyItem;
  server: EmbyServerAccount | null;
  onClick?: (item: EmbyItem) => void;
}> = ({ item, server, onClick }) => {
  const { pushRoute } = useAppStore();
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  const thumbUrl = !errored
    ? resolveBackdropUrl(server, item, 520) ?? resolvePosterUrl(server, item, 400)
    : undefined;

  const handleOpen = () => {
    if (onClick) {
      onClick(item);
      return;
    }
    if (item.type === "Person") {
      pushRoute({
        kind: "person-detail",
        personId: item.id,
        personName: item.name,
      });
    } else if (item.type === "BoxSet") {
      pushRoute({
        kind: "collection-detail",
        collectionId: item.id,
        title: item.name,
        collectionName: item.name,
      });
    } else if (item.type === "Series") {
      pushRoute({ kind: "series-detail", seriesId: item.id });
    } else if (item.type === "Folder") {
      pushRoute({
        kind: "library",
        libraryId: item.id,
        libraryName: item.name,
        collectionType: "mixed",
      });
    } else {
      pushRoute({ kind: "movie-detail", itemId: item.id });
    }
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="group flex flex-col text-left outline-none"
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-[10px] border border-white/[0.06] bg-[#1A212B] transition-all duration-200 group-hover:scale-[1.03] group-hover:border-white/[0.24] group-hover:shadow-[0_8px_20px_rgba(0,0,0,0.42)]">
        {thumbUrl ? (
          <>
            {!loaded && <div className="absolute inset-0 animate-pulse bg-[#1E2631]" />}
            <img
              src={thumbUrl}
              alt={item.name}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={() => setErrored(true)}
              className={cn(
                "h-full w-full object-cover transition-opacity duration-200",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-r from-[#222933] to-[#171D25] text-white/25">
            <Film className="h-7 w-7 stroke-[1.5]" />
          </div>
        )}

        {item.userData?.played && (
          <span className="absolute right-1.5 top-1.5 inline-flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#F5F7FA] text-[#0E1318]">
            <Check className="h-3 w-3 stroke-[2.75]" />
          </span>
        )}

        {item.type === "Folder" && (
          <span className="absolute bottom-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/65 text-white/85">
            <Folder className="h-3.5 w-3.5" />
          </span>
        )}
      </div>

      <div className="mt-2 line-clamp-2 text-[13.5px] font-medium leading-[1.38] text-[#F5F7FA]">
        {item.name}
      </div>
      <div className="mt-0.5 text-[12px] text-white/55">
        {item.productionYear ?? "—"}
      </div>
    </button>
  );
};

/**
 * 2x2 Collage / Placeholder Card for Genres (`09_movies_library_genres.png`), Tags (`10`), Collections (`11`)
 */
export const GenreCollageCard: React.FC<{
  tag: EmbyFilterTag;
  server: EmbyServerAccount | null;
  variant?: "genre" | "tag" | "collection";
  fallbackPosters?: string[];
  onClick: (tag: EmbyFilterTag) => void;
}> = ({ tag, server, variant = "genre", fallbackPosters = [], onClick }) => {
  const rawUrls = (tag.previewPosters ?? [])
    .slice(0, 4)
    .map((p) =>
      buildEmbyImageUrl(server, p.itemId, "Primary", {
        tag: p.imageTag,
        maxWidth: 240,
      }),
    )
    .filter((u): u is string => Boolean(u));

  const urls = rawUrls.length > 0 ? rawUrls : fallbackPosters.slice(0, 4);
  const quad =
    urls.length > 0
      ? Array.from({ length: 4 }, (_, idx) => urls[idx % urls.length])
      : [];

  return (
    <button
      type="button"
      onClick={() => onClick(tag)}
      className="group flex flex-col text-left outline-none"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-[12px] border border-white/[0.06] bg-[#1B212A] transition-all duration-200 group-hover:scale-[1.03] group-hover:border-white/[0.24] group-hover:shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
        {variant === "genre" && quad.length > 0 ? (
          <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-[1px] bg-black/30">
            {quad.map((u, idx) => (
              <img
                key={idx}
                src={u}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ))}
          </div>
        ) : variant === "collection" ? (
          <div className="flex h-full w-full items-center justify-center bg-[#1E242D] text-white/35">
            <Clapperboard className="h-8 w-8 stroke-[1.5]" />
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#232B36] to-[#151A22] p-3 text-center text-white/45">
            <Tag className="h-6 w-6 stroke-[1.5]" />
          </div>
        )}
      </div>

      <span className="mt-2 truncate text-[13.5px] font-medium text-[#F5F7FA]">
        {tag.name}
      </span>
      {typeof tag.itemCount === "number" && (
        <span className="text-[11.5px] text-white/50">{tag.itemCount} 项目</span>
      )}
    </button>
  );
};
