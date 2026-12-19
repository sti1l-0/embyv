import type { DanmakuComment, DanmakuSettings } from "@/types";

export interface CompiledKeywordRule {
  raw: string;
  regex: RegExp | null;
  lower: string;
}

/**
 * Compile keyword rules. Supports plain case-insensitive substring matching
 * and `/pattern/` or `/pattern/flags` regex syntax.
 */
export function compileKeywordRules(keywords?: string[]): CompiledKeywordRule[] {
  if (!Array.isArray(keywords) || keywords.length === 0) return [];
  const rules: CompiledKeywordRule[] = [];
  for (const rawItem of keywords) {
    const raw = rawItem.trim();
    if (!raw) continue;
    if (raw.length >= 2 && raw.startsWith("/")) {
      const lastSlash = raw.lastIndexOf("/");
      if (lastSlash > 0) {
        const pattern = raw.slice(1, lastSlash);
        const flags = raw.slice(lastSlash + 1) || "i";
        try {
          rules.push({
            raw,
            regex: new RegExp(pattern, flags.includes("i") ? flags : `${flags}i`),
            lower: raw.toLowerCase(),
          });
          continue;
        } catch {
          // Fall back to literal substring match if regex is invalid
        }
      }
    }
    rules.push({
      raw,
      regex: null,
      lower: raw.toLowerCase(),
    });
  }
  return rules;
}

export function isWhiteColorHex(colorHex?: string): boolean {
  if (!colorHex) return true;
  const normalized = colorHex.trim().toUpperCase();
  return (
    normalized === "#FFFFFF" ||
    normalized === "#FFF" ||
    normalized === "#FEFEFE" ||
    normalized === "#F5F7FA"
  );
}

export function shouldBlockDanmaku(
  comment: DanmakuComment,
  settings: DanmakuSettings,
  compiledRules: CompiledKeywordRule[],
): boolean {
  if (comment.mode === "scroll" && settings.blockScroll) return true;
  if (comment.mode === "top" && settings.blockTop) return true;
  if (comment.mode === "bottom" && settings.blockBottom) return true;
  if (settings.blockColor && !isWhiteColorHex(comment.colorHex)) return true;

  if (compiledRules.length > 0 && comment.text) {
    const lowerText = comment.text.toLowerCase();
    for (const rule of compiledRules) {
      if (rule.regex) {
        if (rule.regex.test(comment.text)) return true;
      } else if (lowerText.includes(rule.lower)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Filter comments by type/color/keyword and optionally merge identical comments
 * occurring within `mergeWindowSec` seconds into `text ×N`.
 */
export function processDanmakuComments(
  comments: DanmakuComment[],
  settings: DanmakuSettings,
  mergeWindowSec = 2.5,
): {
  processed: DanmakuComment[];
  blockedCount: number;
  mergedCount: number;
} {
  if (!comments.length) {
    return { processed: [], blockedCount: 0, mergedCount: 0 };
  }

  const compiledRules = compileKeywordRules(settings.blockedKeywords);
  const filtered: DanmakuComment[] = [];
  let blockedCount = 0;

  for (const c of comments) {
    if (shouldBlockDanmaku(c, settings, compiledRules)) {
      blockedCount++;
    } else {
      filtered.push(c);
    }
  }

  if (!settings.mergeDuplicates || filtered.length <= 1) {
    return { processed: filtered, blockedCount, mergedCount: 0 };
  }

  const merged: DanmakuComment[] = [];
  let mergedCount = 0;
  // Map key = `${mode}|${normalizedText}` -> index in `merged` + count
  const recentMap = new Map<string, { index: number; count: number; baseText: string }>();

  for (const c of filtered) {
    const norm = c.text.trim().toLowerCase();
    const key = `${c.mode}|${norm}`;
    const existing = recentMap.get(key);
    if (
      existing &&
      c.timeSeconds - merged[existing.index].timeSeconds <= mergeWindowSec
    ) {
      existing.count += 1;
      mergedCount += 1;
      merged[existing.index] = {
        ...merged[existing.index],
        text: `${existing.baseText} ×${existing.count}`,
      };
    } else {
      const idx = merged.length;
      merged.push(c);
      recentMap.set(key, { index: idx, count: 1, baseText: c.text });
    }
  }

  return { processed: merged, blockedCount, mergedCount };
}

/**
 * Merge two danmaku comment pools (e.g. Bilibili + DandanPlay) sorted by timeSeconds
 * and deduplicated when same mode + text occur within 0.8s.
 */
export function mergeDanmakuPools(
  existing: DanmakuComment[],
  incoming: DanmakuComment[],
): DanmakuComment[] {
  const combined = [...existing, ...incoming].sort(
    (a, b) => a.timeSeconds - b.timeSeconds,
  );
  const result: DanmakuComment[] = [];
  const lastSeen = new Map<string, number>();

  for (const c of combined) {
    const key = `${c.mode}|${c.text.trim().toLowerCase()}`;
    const prevTime = lastSeen.get(key);
    if (prevTime !== undefined && Math.abs(c.timeSeconds - prevTime) <= 0.8) {
      continue;
    }
    lastSeen.set(key, c.timeSeconds);
    result.push(c);
  }
  return result;
}

// Per-video danmaku memory (remember manually selected episode & delay offset)
const DANMAKU_MEMORY_KEY = "emby_mpv_danmaku_memory_v1";
const MAX_MEMORY_ENTRIES = 120;

export interface DanmakuVideoMemory {
  episodeId?: number;
  animeTitle?: string | null;
  episodeTitle?: string | null;
  delaySeconds?: number;
  updatedAt: number;
}

function readMemoryMap(): Record<string, DanmakuVideoMemory> {
  try {
    const raw = window.localStorage.getItem(DANMAKU_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeMemoryMap(map: Record<string, DanmakuVideoMemory>): void {
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_MEMORY_ENTRIES) {
      entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(0, MAX_MEMORY_ENTRIES));
      window.localStorage.setItem(DANMAKU_MEMORY_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(DANMAKU_MEMORY_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getDanmakuVideoMemory(itemId: string): DanmakuVideoMemory | null {
  if (!itemId) return null;
  const map = readMemoryMap();
  return map[itemId] ?? null;
}

export function saveDanmakuVideoMemory(
  itemId: string,
  patch: Partial<DanmakuVideoMemory>,
): void {
  if (!itemId) return;
  const map = readMemoryMap();
  map[itemId] = {
    ...(map[itemId] ?? { updatedAt: Date.now() }),
    ...patch,
    updatedAt: Date.now(),
  };
  writeMemoryMap(map);
}
