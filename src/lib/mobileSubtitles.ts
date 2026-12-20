export interface SubtitleMoveSpec {
  x1Ratio: number;
  y1Ratio: number;
  x2Ratio: number;
  y2Ratio: number;
  /** Start/end offsets relative to cue.start in seconds */
  t1Sec: number;
  t2Sec: number;
}

export interface SubtitleCueStyle {
  isAss?: boolean;
  color?: string;
  outlineColor?: string;
  fontFamily?: string;
  /** Font size expressed as fraction of PlayResY (e.g. 0.05 = 5% of video height) */
  fontSizeRatio?: number;
  bold?: boolean;
  italic?: boolean;
  /** ASS numpad alignment 1..9 (default 2 = bottom-center) */
  alignment: number;
  /** Optional explicit `\pos(x,y)` normalized 0..1 relative to video frame */
  posXRatio?: number;
  posYRatio?: number;
  /** Optional `\move(x1,y1,x2,y2[,t1,t2])` normalized 0..1 relative to video frame */
  move?: SubtitleMoveSpec;
  /** Optional Z-axis rotation in degrees (`\frz<deg>`, CSS rotates opposite sign) */
  rotateZDeg?: number;
  marginLRatio?: number;
  marginRRatio?: number;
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
  marginL: number;
  marginR: number;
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

/**
 * Convert ASS `\an1..9` numpad alignment into CSS translate percentages
 * so positioned cues anchor at the exact corner/edge/center specified by ASS.
 */
export function getAssAnchorTranslate(alignment: number): string {
  const col = (alignment - 1) % 3; // 0=left, 1=center, 2=right
  const row = Math.floor((alignment - 1) / 3); // 0=bottom, 1=middle, 2=top
  const tx = col === 0 ? "0%" : col === 2 ? "-100%" : "-50%";
  const ty = row === 2 ? "0%" : row === 0 ? "-100%" : "-50%";
  return `translate(${tx}, ${ty})`;
}

/**
 * Resolve current normalized `(xRatio, yRatio)` for a positioned or moving cue at `timeSec`.
 */
export function resolveCuePosition(
  cue: SubtitleCue,
  timeSec: number,
): { xRatio: number; yRatio: number } | null {
  const { posXRatio, posYRatio, move } = cue.style;
  if (move) {
    const elapsed = timeSec - cue.start;
    const span = move.t2Sec - move.t1Sec;
    const t =
      span > 0.001
        ? Math.max(0, Math.min(1, (elapsed - move.t1Sec) / span))
        : elapsed >= move.t1Sec
          ? 1
          : 0;
    return {
      xRatio: move.x1Ratio + (move.x2Ratio - move.x1Ratio) * t,
      yRatio: move.y1Ratio + (move.y2Ratio - move.y1Ratio) * t,
    };
  }
  if (posXRatio != null && posYRatio != null) {
    return { xRatio: posXRatio, yRatio: posYRatio };
  }
  return null;
}

export function parseSubtitleText(content: string): SubtitleCue[] {
  const normalized = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  // Full ASS/SSA parser preserving [Script Info], [V4+ Styles], margins, \pos, \move, \frz, colors & fonts
  if (normalized.includes("[Events]") && normalized.includes("Dialogue:")) {
    let playResX = 0;
    let playResY = 0;
    const styles = new Map<string, ParsedAssStyle>();
    let styleFormat: string[] = [];
    let eventFormat: string[] = [];
    let currentSection = "";

    const rawEvents: {
      start: number;
      end: number;
      styleName: string;
      marginL: number;
      marginR: number;
      marginV: number;
      rawText: string;
    }[] = [];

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
            marginL: Number(get("marginl")) || 0,
            marginR: Number(get("marginr")) || 0,
            marginV: Number(get("marginv")) || 0,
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
          const marginL = Number(fields[colIdx("marginl", 5)]) || 0;
          const marginR = Number(fields[colIdx("marginr", 6)]) || 0;
          const marginV = Number(fields[colIdx("marginv", 7)]) || 0;
          const rawText = fields[colIdx("text", 9)] || "";

          // Skip ASS vector drawings (`\p1`, `\p2`, etc.)
          if (/\\p[1-9]\b/.test(rawText)) continue;

          if (end > start) {
            rawEvents.push({ start, end, styleName, marginL, marginR, marginV, rawText });
          }
        }
      }
    }

    // Resolve PlayResX / PlayResY fallbacks per ASS spec
    if (playResX <= 0 && playResY <= 0) {
      playResX = 384;
      playResY = 288;
    } else if (playResX <= 0) {
      playResX = Math.round((playResY * 16) / 9);
    } else if (playResY <= 0) {
      playResY = Math.round((playResX * 9) / 16);
    }

    const cues: SubtitleCue[] = [];
    for (const ev of rawEvents) {
      const base = styles.get(ev.styleName) ?? styles.get("Default");
      const effMarginL = ev.marginL > 0 ? ev.marginL : base?.marginL ?? 0;
      const effMarginR = ev.marginR > 0 ? ev.marginR : base?.marginR ?? 0;
      const effMarginV = ev.marginV > 0 ? ev.marginV : base?.marginV ?? 0;

      const cueStyle: SubtitleCueStyle = {
        isAss: true,
        color: base?.primaryColor ?? "#FFFFFF",
        outlineColor: base?.outlineColor ?? "rgba(0,0,0,0.92)",
        fontFamily: base?.fontFamily,
        fontSizeRatio: base ? base.fontSize / playResY : 0.048,
        bold: base?.bold ?? false,
        italic: base?.italic ?? false,
        alignment: base?.alignment ?? 2,
        marginLRatio: effMarginL / playResX,
        marginRRatio: effMarginR / playResX,
        marginVRatio: effMarginV / playResY,
        outlinePx: base ? Math.max(0.5, Math.min(4, base.outline)) : 2,
      };

      const tagBlocks = ev.rawText.match(/\{[^}]*\}/g) ?? [];
      for (const block of tagBlocks) {
        const an = block.match(/\\an([1-9])/);
        if (an) cueStyle.alignment = Number(an[1]);

        const pos = block.match(/\\pos\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/);
        if (pos) {
          cueStyle.posXRatio = Number(pos[1]) / playResX;
          cueStyle.posYRatio = Number(pos[2]) / playResY;
        }

        const move = block.match(
          /\\move\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)(?:\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+))?\s*\)/,
        );
        if (move) {
          const dur = Math.max(0.01, ev.end - ev.start);
          const t1Sec = move[5] != null ? Number(move[5]) / 1000 : 0;
          const t2Sec = move[6] != null ? Number(move[6]) / 1000 : dur;
          cueStyle.move = {
            x1Ratio: Number(move[1]) / playResX,
            y1Ratio: Number(move[2]) / playResY,
            x2Ratio: Number(move[3]) / playResX,
            y2Ratio: Number(move[4]) / playResY,
            t1Sec,
            t2Sec,
          };
        }

        const frz = block.match(/\\frz?(-?[\d.]+)/);
        if (frz) {
          const deg = Number(frz[1]);
          if (Number.isFinite(deg)) cueStyle.rotateZDeg = deg;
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

        const bord = block.match(/\\bord([\d.]+)/);
        if (bord && Number.isFinite(Number(bord[1]))) {
          cueStyle.outlinePx = Math.max(0, Math.min(4, Number(bord[1])));
        }

        const boldTag = block.match(/\\b([01])/);
        if (boldTag) cueStyle.bold = boldTag[1] === "1";

        const italicTag = block.match(/\\i([01])/);
        if (italicTag) cueStyle.italic = italicTag[1] === "1";

        const fnTag = block.match(/\\fn([^\\}]+)/);
        if (fnTag) cueStyle.fontFamily = fnTag[1].trim();
      }

      const text = cleanPlainText(ev.rawText);
      if (text) {
        cues.push({ start: ev.start, end: ev.end, text, style: cueStyle });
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
          isAss: false,
          alignment: 2,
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
