import React, { useEffect, useState } from "react";
import { cn } from "@/lib/format";

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
]);

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);

export function buildShortcutFromEvent(
  e: KeyboardEvent,
  options?: { forBossKey?: boolean },
): { combo: string; hasModifier: boolean } | null {
  if (MODIFIER_CODES.has(e.code) || MODIFIER_KEYS.has(e.key)) {
    return null;
  }

  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Win");

  let mainKey = e.code || e.key;
  if (options?.forBossKey) {
    if (e.code.startsWith("Key") && e.code.length === 4) {
      mainKey = e.code.slice(3).toUpperCase();
    } else if (e.code.startsWith("Digit") && e.code.length === 6) {
      mainKey = e.code.slice(5);
    } else if (/^F\d{1,2}$/i.test(e.code)) {
      mainKey = e.code.toUpperCase();
    } else if (e.code === "Backquote") {
      mainKey = "Backquote";
    } else if (e.code === "Space") {
      mainKey = "Space";
    } else if (e.code.startsWith("Arrow")) {
      mainKey = e.code;
    } else if (e.key && e.key.length === 1) {
      mainKey = e.key.toUpperCase();
    }
  } else if (!mainKey) {
    mainKey = e.key;
  }

  const combo = [...mods, mainKey].join("+");
  return { combo, hasModifier: mods.length > 0 };
}

function normalizeMainKeyToken(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower.startsWith("key") && lower.length === 4) {
    return lower.slice(3);
  }
  if (lower.startsWith("digit") && lower.length === 6) {
    return lower.slice(5);
  }
  if (lower === " ") return "space";
  if (lower === "`" || lower === "~") return "backquote";
  if (lower === "left") return "arrowleft";
  if (lower === "right") return "arrowright";
  if (lower === "up") return "arrowup";
  if (lower === "down") return "arrowdown";
  return lower;
}

export function matchesShortcutEvent(
  e: KeyboardEvent,
  binding: string | undefined | null,
): boolean {
  if (!binding || !binding.trim()) return false;
  const parts = binding
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;

  let wantCtrl = false;
  let wantAlt = false;
  let wantShift = false;
  let wantMeta = false;
  let targetMain = "";

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].toLowerCase();
    if (i < parts.length - 1) {
      if (p === "ctrl" || p === "control") {
        wantCtrl = true;
        continue;
      }
      if (p === "alt" || p === "option") {
        wantAlt = true;
        continue;
      }
      if (p === "shift") {
        wantShift = true;
        continue;
      }
      if (p === "win" || p === "meta" || p === "super" || p === "cmd") {
        wantMeta = true;
        continue;
      }
    }
    targetMain = normalizeMainKeyToken(parts[i]);
  }

  if (
    Boolean(e.ctrlKey) !== wantCtrl ||
    Boolean(e.altKey) !== wantAlt ||
    Boolean(e.shiftKey) !== wantShift ||
    Boolean(e.metaKey) !== wantMeta
  ) {
    return false;
  }

  const eventCodeNorm = normalizeMainKeyToken(e.code || "");
  const eventKeyNorm = normalizeMainKeyToken(e.key || "");
  return targetMain !== "" && (targetMain === eventCodeNorm || targetMain === eventKeyNorm);
}

export function formatShortcutDisplay(binding: string | undefined): string {
  if (!binding || !binding.trim()) return "未设置";
  const parts = binding
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);

  const prettyPart = (token: string, isSingle: boolean): string => {
    if (token === "Space" || token.toLowerCase() === "space") {
      return isSingle ? "Space 空格" : "Space";
    }
    if (token === "ArrowLeft") return isSingle ? "← 左方向键" : "←";
    if (token === "ArrowRight") return isSingle ? "→ 右方向键" : "→";
    if (token === "ArrowUp") return isSingle ? "↑ 上方向键" : "↑";
    if (token === "ArrowDown") return isSingle ? "↓ 下方向键" : "↓";
    if (token === "Backquote") return "~";
    if (token === "BracketLeft") return "[";
    if (token === "BracketRight") return "]";
    if (token.startsWith("Key") && token.length === 4) {
      return token.slice(3).toUpperCase();
    }
    if (token.startsWith("Digit") && token.length === 6) {
      return token.slice(5);
    }
    return token;
  };

  const isSingle = parts.length === 1;
  return parts.map((p) => prettyPart(p, isSingle)).join(" + ");
}

interface ShortcutRecorderButtonProps {
  value: string;
  onChange: (nextShortcut: string) => void;
  requireModifier?: boolean;
  forBossKey?: boolean;
  suffixBadge?: string;
  onValidationWarning?: (message: string) => void;
}

/**
 * Interactive Keybinding Recorder Capsule (`DESIGN_SPEC_ITER2.md` §5.2)
 */
export const ShortcutRecorderButton: React.FC<ShortcutRecorderButtonProps> = ({
  value,
  onChange,
  requireModifier = false,
  forBossKey = false,
  suffixBadge,
  onValidationWarning,
}) => {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setRecording(false);
        return;
      }

      const parsed = buildShortcutFromEvent(e, { forBossKey });
      if (!parsed) return;

      const isFunctionKey = /^F\d{1,2}$/i.test(e.code);
      if (requireModifier && !parsed.hasModifier && !isFunctionKey) {
        onValidationWarning?.(
          "全局老板键需包含 Ctrl / Alt / Shift 修饰键（或使用 F1–F12 功能键），以免冲突",
        );
        return;
      }

      onChange(parsed.combo);
      setRecording(false);
    };

    const handleOutsideClick = () => {
      setRecording(false);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handleOutsideClick);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [forBossKey, onChange, onValidationWarning, recording, requireModifier]);

  return (
    <button
      type="button"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        setRecording((prev) => !prev);
      }}
      className={cn(
        "inline-flex h-[34px] min-w-[128px] cursor-pointer items-center justify-center gap-2 rounded-full px-3.5 font-mono text-[12.5px] font-semibold transition",
        recording
          ? "border-[1.5px] border-[#F5F7FA] bg-[#F5F7FA]/[0.14] text-white shadow-[0_0_0_3px_rgba(245,247,250,0.10)]"
          : "border border-white/[0.14] bg-[#20262E] text-[#F5F7FA] hover:border-white/[0.26] hover:bg-[#2A313B]",
      )}
    >
      {recording ? (
        <>
          <span className="h-[6px] w-[6px] animate-pulse rounded-full bg-white" />
          <span className="font-sans text-[12px] font-medium">
            请按键... (Esc取消)
          </span>
        </>
      ) : (
        <>
          <span>{formatShortcutDisplay(value)}</span>
          {suffixBadge && (
            <span className="rounded-full bg-white/[0.12] px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-white/80">
              {suffixBadge}
            </span>
          )}
        </>
      )}
    </button>
  );
};
