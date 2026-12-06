import React from "react";
import { Clapperboard } from "lucide-react";
import { buildEmbyImageUrl, resolvePosterUrl } from "@/services";
import type { EmbyItem, EmbyLibraryView, EmbyServerAccount } from "@/types";

export interface LibraryEntryCardProps {
  view: EmbyLibraryView;
  server: EmbyServerAccount | null;
  /** Optional fallback items from `latestItems` if `view.previewPosters` is empty */
  fallbackItems?: EmbyItem[];
  onClick: (view: EmbyLibraryView) => void;
}

/**
 * Home Media Library Entry Card (`01_home.png`, `206x118px`):
 * - Populated Movies / TV shows: 4 vertical 2:3 poster strips side-by-side in top 76% (`90px`)
 *   + vertically flipped `scaleY(-1)` mirror reflection with dark fade in bottom 24% (`28px`).
 * - Empty / BoxSets ("合集"): Dark slate surface with centered clapperboard icon.
 */
export const LibraryEntryCard: React.FC<LibraryEntryCardProps> = ({
  view,
  server,
  fallbackItems = [],
  onClick,
}) => {
  const posterUrls: string[] = (() => {
    if (view.collectionType === "boxsets" && view.previewPosters.length === 0 && fallbackItems.length === 0) {
      return [];
    }

    const fromPreview = (view.previewPosters ?? [])
      .slice(0, 4)
      .map((p) =>
        buildEmbyImageUrl(server, p.itemId, "Primary", {
          tag: p.imageTag,
          maxWidth: 220,
        }),
      )
      .filter((u): u is string => Boolean(u));

    if (fromPreview.length > 0) {
      return fromPreview;
    }

    const fromFallback = fallbackItems
      .slice(0, 4)
      .map((it) => resolvePosterUrl(server, it, 220))
      .filter((u): u is string => Boolean(u));

    if (fromFallback.length > 0) {
      return fromFallback;
    }

    if (view.primaryImageTag) {
      const viewImg = buildEmbyImageUrl(server, view.id, "Primary", {
        tag: view.primaryImageTag,
        maxWidth: 420,
      });
      return viewImg ? [viewImg] : [];
    }

    return [];
  })();

  // Pad 1..3 posters smoothly up to 4 strips if needed when building the 4-strip collage
  const strips =
    posterUrls.length >= 2
      ? Array.from({ length: 4 }, (_, idx) => posterUrls[idx % posterUrls.length])
      : posterUrls;

  return (
    <button
      type="button"
      onClick={() => onClick(view)}
      className="group flex w-[206px] shrink-0 flex-col text-left outline-none"
    >
      <div className="relative h-[118px] w-[206px] overflow-hidden rounded-[12px] border border-white/[0.08] bg-[#22272E]/80 transition-all duration-200 ease-out group-hover:scale-[1.03] group-hover:border-white/[0.24] group-hover:shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
        {strips.length >= 2 ? (
          <div className="flex h-full w-full flex-col">
            {/* Top 76% (`90px`): 4 vertical poster strips side-by-side */}
            <div className="grid h-[90px] w-full grid-cols-4 gap-[1px] bg-black/40">
              {strips.map((url, idx) => (
                <div key={`top-${idx}`} className="h-full w-full overflow-hidden bg-[#181E26]">
                  <img
                    src={url}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover object-center"
                  />
                </div>
              ))}
            </div>

            {/* Bottom 24% (`28px`): Mirrored reflection (`scaleY(-1)`) + dark gradient fade (`01_home.png`) */}
            <div className="relative h-[28px] w-full overflow-hidden">
              <div className="grid h-[90px] w-full -translate-y-[62px] scale-y-[-1] grid-cols-4 gap-[1px] opacity-75 blur-[0.6px]">
                {strips.map((url, idx) => (
                  <div key={`ref-${idx}`} className="h-full w-full overflow-hidden">
                    <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </div>
                ))}
              </div>
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(to bottom, rgba(16, 20, 26, 0.30) 0%, rgba(16, 20, 26, 0.88) 78%, rgba(16, 20, 26, 0.96) 100%)",
                }}
              />
            </div>
          </div>
        ) : strips.length === 1 ? (
          <img
            src={strips[0]}
            alt={view.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          /* Clapperboard Placeholder (`01_home.png` "合集") */
          <div className="flex h-full w-full items-center justify-center bg-[#232830]/85 text-white/45 group-hover:text-white/65 transition">
            <Clapperboard className="h-7 w-7 stroke-[1.75]" />
          </div>
        )}
      </div>

      <span className="mt-2 truncate text-[13.5px] font-medium text-[#F5F7FA]">
        {view.name}
      </span>
    </button>
  );
};
