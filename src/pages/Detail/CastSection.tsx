import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, User } from "lucide-react";
import { buildEmbyImageUrl } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import type { EmbyPersonRole, EmbyServerAccount } from "@/types";

interface CastSectionProps {
  people: EmbyPersonRole[];
  server: EmbyServerAccount | null;
}

const PersonAvatar: React.FC<{
  person: EmbyPersonRole;
  server: EmbyServerAccount | null;
  onSelectPerson: (person: EmbyPersonRole) => void;
}> = ({ person, server, onSelectPerson }) => {
  const [imgError, setImgError] = useState(false);

  const avatarUrl =
    person.primaryImageTag && !imgError
      ? buildEmbyImageUrl(server, person.id, "Primary", {
          tag: person.primaryImageTag,
          maxWidth: 220,
          maxHeight: 220,
        })
      : undefined;

  return (
    <button
      type="button"
      onClick={() => onSelectPerson(person)}
      className="group/person w-[86px] shrink-0 cursor-pointer text-center outline-none"
    >
      <div className="mx-auto flex h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-full border border-white/[0.08] bg-[#1B222C] transition duration-200 group-hover/person:scale-[1.04] group-hover/person:border-white/[0.28] group-focus-visible/person:border-white/50">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={person.name}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <User className="h-7 w-7 text-white/60" strokeWidth={1.6} />
        )}
      </div>

      <div
        title={person.name}
        className="mt-[8px] truncate text-[13px] font-medium text-[#F5F7FA] transition group-hover/person:text-white"
      >
        {person.name}
      </div>

      {person.role && (
        <div
          title={person.role}
          className="mt-[2px] truncate text-[11.5px] text-white/[0.62]"
        >
          {person.role}
        </div>
      )}
    </button>
  );
};

/**
 * Horizontal Cast scroll row (`18_movie_detail_scrolled.png`, `29_series_episode_numbers.png`)
 * with circular `76px` clickable avatars routing to `PersonDetailPage` (`24`–`25`).
 */
export const CastSection: React.FC<CastSectionProps> = ({ people, server }) => {
  const { pushRoute } = useAppStore();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateScrollEdges();
    const el = scrollRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => updateScrollEdges());
    observer.observe(el);
    return () => observer.disconnect();
  }, [people, updateScrollEdges]);

  if (!people || people.length === 0) {
    return null;
  }

  const handleSelectPerson = (person: EmbyPersonRole) => {
    if (person.id) {
      pushRoute({
        kind: "person-detail",
        personId: person.id,
        personName: person.name,
      });
    } else if (person.name) {
      pushRoute({
        kind: "search",
        initialKeyword: person.name,
      });
    }
  };

  const scrollByStep = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(360, Math.floor(el.clientWidth * 0.72)),
      behavior: "smooth",
    });
  };

  return (
    <section className="relative z-10 px-[44px] pt-[28px]">
      <h2 className="mb-[14px] text-[17px] font-bold leading-[1.35] text-[#F5F7FA]">
        演职人员
      </h2>

      <div className="group/cast relative">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByStep(-1)}
            aria-label="向左滚动演职人员"
            className="absolute left-1 top-[20px] z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.16] bg-[#161C24]/88 text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-xl transition group-hover/cast:opacity-100 hover:bg-[#222A35]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}

        <div
          ref={scrollRef}
          onScroll={updateScrollEdges}
          onWheel={(e) => {
            const el = scrollRef.current;
            if (!el) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
              el.scrollLeft += e.deltaY;
            }
          }}
          className="flex gap-[26px] overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {people.map((person, index) => (
            <PersonAvatar
              key={`${person.id || person.name}_${index}`}
              person={person}
              server={server}
              onSelectPerson={handleSelectPerson}
            />
          ))}
        </div>

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByStep(1)}
            aria-label="向右滚动演职人员"
            className="absolute right-1 top-[20px] z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.16] bg-[#161C24]/88 text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-xl transition group-hover/cast:opacity-100 hover:bg-[#222A35]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </section>
  );
};
