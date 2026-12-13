import { useCallback, useRef } from "react";

/**
 * Attaches a non-passive `wheel` listener to a horizontally scrollable element
 * so vertical mouse wheel movement scrolls horizontally WITHOUT simultaneously
 * scrolling the parent page vertically.
 *
 * When the strip reaches its left or right boundary, the event is NOT prevented,
 * allowing normal vertical page scrolling to resume smoothly.
 */
export function attachHorizontalWheel(el: HTMLElement): () => void {
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return;
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    if (el.scrollWidth <= el.clientWidth + 1) return;

    const scrollingRight = e.deltaY > 0;
    const atLeftEdge = el.scrollLeft <= 1;
    const atRightEdge = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;

    if ((scrollingRight && !atRightEdge) || (!scrollingRight && !atLeftEdge)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  el.addEventListener("wheel", onWheel, { passive: false });
  return () => el.removeEventListener("wheel", onWheel);
}

/**
 * Callback ref hook that binds `attachHorizontalWheel` to a DOM element and
 * optionally syncs an existing ref object.
 */
export function useHorizontalWheel<T extends HTMLElement = HTMLDivElement>(
  externalRef?: React.MutableRefObject<T | null>,
): (node: T | null) => void {
  const cleanupRef = useRef<(() => void) | null>(null);

  return useCallback(
    (node: T | null) => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (externalRef) {
        externalRef.current = node;
      }
      if (node) {
        cleanupRef.current = attachHorizontalWheel(node);
      }
    },
    [externalRef],
  );
}
