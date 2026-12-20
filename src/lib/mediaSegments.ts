import type {
  MediaSegment,
  MediaSegmentKind,
  MediaSegmentSource,
  MpvChapterItem,
} from "@/types";

const SOURCE_PRIORITY: Record<MediaSegmentSource, number> = {
  embyMarker: 5,
  jellyfinApi: 4,
  chapterName: 3,
  introDb: 2,
  aniSkip: 1,
};

export function formatSegmentSourceLabel(source: MediaSegmentSource): string {
  switch (source) {
    case "embyMarker":
      return "Emby 标记";
    case "jellyfinApi":
      return "Jellyfin";
    case "chapterName":
      return "视频章节";
    case "introDb":
      return "IntroDB";
    case "aniSkip":
      return "AniSkip";
  }
}

export function defaultSegmentLabel(kind: MediaSegmentKind): string {
  switch (kind) {
    case "intro":
      return "片头";
    case "outro":
      return "片尾";
    case "recap":
      return "前情提要";
    case "preview":
      return "下集预告";
  }
}

function classifyChapterTitle(rawTitle: string): MediaSegmentKind | null {
  const trimmed = rawTitle.trim();
  if (!trimmed) return null;

  if (trimmed.includes("片头")) return "intro";
  if (
    trimmed.includes("片尾") ||
    trimmed.includes("演职员表") ||
    trimmed.includes("制作人员")
  ) {
    return "outro";
  }
  if (
    trimmed.includes("前情提要") ||
    trimmed.includes("上集回顾") ||
    trimmed.includes("剧情回顾")
  ) {
    return "recap";
  }
  if (trimmed.includes("下集预告") || trimmed === "预告" || trimmed.endsWith("预告")) {
    return "preview";
  }

  const cleaned = trimmed
    .toLowerCase()
    .replace(/^[\[\(\{\-_:\s]+|[\]\)\}\-_:\s]+$/g, "")
    .trim();
  if (!cleaned) return null;
  if (
    cleaned.startsWith("chapter") ||
    cleaned.startsWith("part ") ||
    cleaned.startsWith("scene")
  ) {
    return null;
  }

  const exactIntro = new Set([
    "op",
    "op1",
    "op2",
    "opening",
    "opening theme",
    "opening credits",
    "opening sequence",
    "opening song",
    "intro",
    "introduction",
    "title sequence",
    "theme song",
    "main title",
    "main titles",
  ]);
  if (exactIntro.has(cleaned)) return "intro";

  const exactOutro = new Set([
    "ed",
    "ed1",
    "ed2",
    "ending",
    "ending theme",
    "ending credits",
    "ending song",
    "outro",
    "credits",
    "end credits",
    "closing",
    "closing credits",
    "closing theme",
    "staff roll",
  ]);
  if (exactOutro.has(cleaned)) return "outro";

  const exactRecap = new Set(["recap", "previously", "previously on", "last time"]);
  if (exactRecap.has(cleaned)) return "recap";

  const exactPreview = new Set([
    "preview",
    "next episode",
    "next episode preview",
    "next time",
    "teaser",
  ]);
  if (exactPreview.has(cleaned)) return "preview";

  const tokens = cleaned.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 6) return null;

  if (tokens[0] === "op" || tokens[0] === "intro" || tokens[0] === "opening") {
    if (
      tokens.length === 1 ||
      ["theme", "song", "credits", "sequence", "title", "1", "2", "3"].includes(
        tokens[1],
      ) ||
      /^(op|intro)[\s:-]/.test(cleaned)
    ) {
      return "intro";
    }
  }

  if (
    tokens[0] === "ed" ||
    tokens[0] === "outro" ||
    tokens[0] === "ending" ||
    tokens[0] === "credits" ||
    tokens[0] === "closing"
  ) {
    if (
      tokens.length === 1 ||
      ["theme", "song", "credits", "sequence", "roll", "1", "2", "3"].includes(
        tokens[1],
      ) ||
      /^(ed|outro|credits)[\s:-]/.test(cleaned)
    ) {
      return "outro";
    }
  }

  if (tokens[0] === "recap" || tokens[0] === "previously") return "recap";
  if (tokens[0] === "preview") return "preview";

  return null;
}

/**
 * Extracts skippable segments from mpv's demuxed MKV/MP4 chapter list
 * (covers cases where Emby replaced file chapters with 5-minute placeholders).
 */
export function extractSegmentsFromMpvChapters(
  chapters: MpvChapterItem[],
  durationSeconds: number,
): MediaSegment[] {
  if (!chapters || chapters.length === 0) return [];
  const sorted = [...chapters].sort((a, b) => a.timeSeconds - b.timeSeconds);
  const out: MediaSegment[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const ch = sorted[i];
    const kind = classifyChapterTitle(ch.title);
    if (!kind) continue;

    const start = Math.max(0, ch.timeSeconds);
    const nextStart = sorted[i + 1]?.timeSeconds;
    let end = nextStart ?? (durationSeconds > 0 ? durationSeconds : 0);
    if (durationSeconds > 10 && end > durationSeconds) {
      end = durationSeconds;
    }

    const len = end - start;
    const maxLen = kind === "outro" ? 720 : 360;
    if (len < 4 || len > maxLen) continue;

    out.push({
      kind,
      startSeconds: Math.round(start * 1000) / 1000,
      endSeconds: Math.round(end * 1000) / 1000,
      source: "chapterName",
      label: defaultSegmentLabel(kind),
    });
  }

  return out;
}

/**
 * Merges segments from backend and mpv chapters, keeping the highest-priority
 * source per segment kind and sorting chronologically.
 */
export function mergeMediaSegments(
  primary: MediaSegment[],
  secondary: MediaSegment[],
): MediaSegment[] {
  const bestByKind = new Map<MediaSegmentKind, MediaSegment>();
  for (const seg of [...primary, ...secondary]) {
    const existing = bestByKind.get(seg.kind);
    if (
      !existing ||
      SOURCE_PRIORITY[seg.source] > SOURCE_PRIORITY[existing.source]
    ) {
      bestByKind.set(seg.kind, seg);
    }
  }
  return Array.from(bestByKind.values()).sort(
    (a, b) => a.startSeconds - b.startSeconds,
  );
}

/**
 * Returns the active segment covering `positionSeconds` (with a small end margin
 * so the button doesn't flash at the exact last frame).
 */
export function findActiveMediaSegment(
  segments: MediaSegment[],
  positionSeconds: number,
): MediaSegment | null {
  if (!segments.length || !Number.isFinite(positionSeconds)) return null;
  for (const seg of segments) {
    if (
      positionSeconds >= seg.startSeconds - 0.25 &&
      positionSeconds < seg.endSeconds - 0.75
    ) {
      return seg;
    }
  }
  return null;
}
