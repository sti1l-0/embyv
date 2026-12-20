export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/\{[^}]*\}/g, "") // Strip ASS override tags like {\pos(x,y)}
    .replace(/\\N/g, "\n")
    .replace(/<[^>]+>/g, "") // Strip basic HTML/VTT tags
    .trim();
}

export function parseSubtitleText(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // Detect ASS/SSA format
  if (normalized.includes("[Events]") && normalized.includes("Dialogue:")) {
    const cues: SubtitleCue[] = [];
    for (const line of normalized.split("\n")) {
      if (!line.startsWith("Dialogue:")) continue;
      const body = line.slice("Dialogue:".length).trim();
      const fields = body.split(",");
      if (fields.length < 10) continue;
      const start = parseTimestamp(fields[1]);
      const end = parseTimestamp(fields[2]);
      const text = cleanCueText(fields.slice(9).join(","));
      if (text && end > start) {
        cues.push({ start, end, text });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  // Standard WebVTT / SRT parser
  const cues: SubtitleCue[] = [];
  const blocks = normalized.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (lines[0].startsWith("WEBVTT") || lines[0].startsWith("NOTE")) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeLineIdx < 0) continue;

    const [startRaw, endAndSettings] = lines[timeLineIdx].split("-->");
    if (!startRaw || !endAndSettings) continue;
    const endRaw = endAndSettings.trim().split(/\s+/)[0];
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    const text = cleanCueText(lines.slice(timeLineIdx + 1).join("\n"));
    if (text && end > start) {
      cues.push({ start, end, text });
    }
  }

  return cues.sort((a, b) => a.start - b.start);
}

export function getActiveSubtitleLines(cues: SubtitleCue[], timeSec: number): string[] {
  if (cues.length === 0) return [];
  const active: string[] = [];
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.start > timeSec) break;
    if (c.end >= timeSec) {
      active.push(c.text);
    }
  }
  return active;
}
