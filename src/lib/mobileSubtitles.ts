export interface SubtitleCueStyle {
  color?: string;
  outlineColor?: string;
  fontFamily?: string;
  /** Font size expressed as fraction of PlayResY (e.g. 0.05 = 5% of video height) */
  fontSizeRatio?: number;
  bold?: boolean;
  italic?: boolean;
  /** ASS numpad alignment 1..9 (default 2 = bottom-center) */
  alignment: number;
  /** Optional explicit `\pos(x,y)` normalized 0..1 */
  posXRatio?: number;
  posYRatio?: number;
  marginVRatio?: number;
  outlinePx?: number;
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  style: SubtitleCueStyle;
}

interface ParsedAssStyle {
  fontFamily?: string;
  fontSize: number;
  primaryColor?: string;
  outlineColor?: string;
  bold: boolean;
  italic: boolean;
  outline: number;
  alignment: number;
  marginV: number;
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

/**
 * Converts ASS color `&HAABBGGRR` or `&HBBGGRR&` to CSS `rgba(r, g, b, a)`.
 * Note: ASS alpha is inverted (`00` = opaque, `FF` = transparent).
 */
function parseAssColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const hex = raw.trim().replace(/^&H/i, "").replace(/&$/, "");
  if (hex.length !== 6 && hex.length !== 8) return undefined;
  let alpha = 1;
  let bgr = hex;
  if (hex.length === 8) {
    const aa = parseInt(hex.slice(0, 2), 16);
    if (!Number.isNaN(aa)) alpha = Math.max(0, Math.min(1, 1 - aa / 255));
    bgr = hex.slice(2);
  }
  const b = parseInt(bgr.slice(0, 2), 16);
  const g = parseInt(bgr.slice(2, 4), 16);
  const r = parseInt(bgr.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return undefined;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

function cleanPlainText(raw: string): string {
  return raw
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\N/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/<[^>]+>/g, "")
    .trim();
}

export function parseSubtitleText(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // Full ASS/SSA parser preserving [Script Info], [V4+ Styles], and inline override tags
  if (normalized.includes("[Events]") && normalized.includes("Dialogue:")) {
    let playResX = 1920;
    let playResY = 1080;
    const styles = new Map<string, ParsedAssStyle>();
    let styleFormat: string[] = [];
    let eventFormat: string[] = [];
    let currentSection = "";

    const cues: SubtitleCue[] = [];

    for (const rawLine of normalized.split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith(";")) continue;
      if (line.startsWith("[") && line.endsWith("]")) {
        currentSection = line.toLowerCase();
        continue;
      }

      if (currentSection === "[script info]") {
        const idx = line.indexOf(":");
        if (idx > 0) {
          const key = line.slice(0, idx).trim().toLowerCase();
          const val = Number(line.slice(idx + 1).trim());
          if (key === "playresx" && val > 0) playResX = val;
          if (key === "playresy" && val > 0) playResY = val;
        }
        continue;
      }

      if (currentSection === "[v4+ styles]" || currentSection === "[v4 styles]") {
        if (line.startsWith("Format:")) {
          styleFormat = line
            .slice("Format:".length)
            .split(",")
            .map((s) => s.trim().toLowerCase());
        } else if (line.startsWith("Style:")) {
          const cols = line
            .slice("Style:".length)
            .split(",")
            .map((s) => s.trim());
          const get = (k: string) => {
            const i = styleFormat.indexOf(k);
            return i >= 0 ? cols[i] : undefined;
          };
          const name = get("name") || "Default";
          styles.set(name, {
            fontFamily: get("fontname") || undefined,
            fontSize: Number(get("fontsize")) || 48,
            primaryColor: parseAssColor(get("primarycolour")),
            outlineColor: parseAssColor(get("outlinecolour")),
            bold: get("bold") === "-1" || get("bold") === "1",
            italic: get("italic") === "-1" || get("italic") === "1",
            outline: Number(get("outline")) || 2,
            alignment: Number(get("alignment")) || 2,
            marginV: Number(get("marginv")) || 30,
          });
        }
        continue;
      }

      if (currentSection === "[events]") {
        if (line.startsWith("Format:")) {
          eventFormat = line
            .slice("Format:".length)
            .split(",")
            .map((s) => s.trim().toLowerCase());
        } else if (line.startsWith("Dialogue:")) {
          const body = line.slice("Dialogue:".length).trim();
          const expectedCols = eventFormat.length > 0 ? eventFormat.length : 10;
          const fields: string[] = [];
          let startIdx = 0;
          for (let c = 0; c < expectedCols - 1; c++) {
            const comma = body.indexOf(",", startIdx);
            if (comma < 0) break;
            fields.push(body.slice(startIdx, comma).trim());
            startIdx = comma + 1;
          }
          fields.push(body.slice(startIdx));

          const colIdx = (k: string, fallback: number) => {
            const i = eventFormat.indexOf(k);
            return i >= 0 ? i : fallback;
          };

          const start = parseTimestamp(fields[colIdx("start", 1)] || "");
          const end = parseTimestamp(fields[colIdx("end", 2)] || "");
          const styleName = fields[colIdx("style", 3)] || "Default";
          const rawText = fields[colIdx("text", 9)] || "";

          // Skip ASS vector drawings (`\p1`, `\p2`, etc.)
          if (/\\p[1-9]\b/.test(rawText)) continue;

          const base = styles.get(styleName) ?? styles.get("Default");
          const cueStyle: SubtitleCueStyle = {
            color: base?.primaryColor ?? "#FFFFFF",
            outlineColor: base?.outlineColor ?? "rgba(0,0,0,0.92)",
            fontFamily: base?.fontFamily,
            fontSizeRatio: base ? base.fontSize / playResY : 0.046,
            bold: base?.bold ?? false,
            italic: base?.italic ?? false,
            alignment: base?.alignment ?? 2,
            marginVRatio: base ? base.marginV / playResY : 0.04,
            outlinePx: base ? Math.max(1, Math.min(4, base.outline)) : 2,
          };

          // Parse inline override tags inside `{...}`
          const tagBlocks = rawText.match(/\{[^}]*\}/g) ?? [];
          for (const block of tagBlocks) {
            const an = block.match(/\\an([1-9])/);
            if (an) cueStyle.alignment = Number(an[1]);

            const pos = block.match(/\\pos\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/);
            if (pos) {
              cueStyle.posXRatio = Math.max(0.05, Math.min(0.95, Number(pos[1]) / playResX));
              cueStyle.posYRatio = Math.max(0.05, Math.min(0.95, Number(pos[2]) / playResY));
            }

            const primaryCol = block.match(/\\(?:1c|c)(&H[0-9A-Fa-f]{6,8}&?)/);
            if (primaryCol) {
              const parsed = parseAssColor(primaryCol[1]);
              if (parsed) cueStyle.color = parsed;
            }

            const outlineCol = block.match(/\\3c(&H[0-9A-Fa-f]{6,8}&?)/);
            if (outlineCol) {
              const parsed = parseAssColor(outlineCol[1]);
              if (parsed) cueStyle.outlineColor = parsed;
            }

            const fs = block.match(/\\fs([\d.]+)/);
            if (fs && Number(fs[1]) > 0) {
              cueStyle.fontSizeRatio = Number(fs[1]) / playResY;
            }

            const boldTag = block.match(/\\b([01])/);
            if (boldTag) cueStyle.bold = boldTag[1] === "1";

            const italicTag = block.match(/\\i([01])/);
            if (italicTag) cueStyle.italic = italicTag[1] === "1";

            const fnTag = block.match(/\\fn([^\\}]+)/);
            if (fnTag) cueStyle.fontFamily = fnTag[1].trim();
          }

          const text = cleanPlainText(rawText);
          if (text && end > start) {
            cues.push({ start, end, text, style: cueStyle });
          }
        }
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
    const text = cleanPlainText(lines.slice(timeLineIdx + 1).join("\n"));
    if (text && end > start) {
      cues.push({
        start,
        end,
        text,
        style: {
          color: "#FFFFFF",
          outlineColor: "rgba(0,0,0,0.92)",
          fontSizeRatio: 0.044,
          alignment: 2,
          outlinePx: 2,
        },
      });
    }
  }

  return cues.sort((a, b) => a.start - b.start);
}

export function getActiveSubtitleCues(cues: SubtitleCue[], timeSec: number): SubtitleCue[] {
  if (cues.length === 0) return [];
  const active: SubtitleCue[] = [];
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.start > timeSec) break;
    if (c.end >= timeSec) {
      active.push(c);
    }
  }
  return active;
}
