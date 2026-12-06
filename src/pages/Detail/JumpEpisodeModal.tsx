import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { EmbyItem } from "@/types";

interface JumpEpisodeModalProps {
  open: boolean;
  episodes: EmbyItem[];
  onClose: () => void;
  onJumpToEpisode: (episode: EmbyItem) => void;
}

/**
 * Jump-To Episode Modal (`28_series_jump_dialog.png`)
 * Allows jumping directly to episode `1..N` (by `indexNumber` or 1-based ordinal).
 */
export const JumpEpisodeModal: React.FC<JumpEpisodeModalProps> = ({
  open,
  episodes,
  onClose,
  onJumpToEpisode,
}) => {
  const [value, setValue] = useState("");
  const [errorText, setErrorText] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setValue("");
      setErrorText("");
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  if (!open) return null;

  const minEp =
    episodes.length > 0
      ? Math.min(...episodes.map((ep, idx) => ep.indexNumber ?? idx + 1))
      : 1;
  const maxEp =
    episodes.length > 0
      ? Math.max(...episodes.map((ep, idx) => ep.indexNumber ?? idx + 1), episodes.length)
      : 1;

  const handleConfirm = (e?: React.FormEvent) => {
    e?.preventDefault();
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      setErrorText(`请输入有效的集数 (${minEp} - ${maxEp})`);
      return;
    }

    const byIndexNumber = episodes.find((ep) => ep.indexNumber === parsed);
    const target = byIndexNumber ?? episodes[parsed - 1];
    if (!target) {
      setErrorText(`未找到第 ${parsed} 集 (当前季范围: ${minEp} - ${maxEp})`);
      return;
    }

    onJumpToEpisode(target);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/52 px-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <form
        onSubmit={handleConfirm}
        className="w-[356px] rounded-[20px] border border-white/[0.12] bg-[#161B22] p-[22px] shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[18px] font-bold leading-[1.35] text-[#F5F7FA]">
            跳至
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-[32px] w-[32px] items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/75 transition hover:bg-[#2A313B] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-[18px]">
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            value={value}
            onChange={(e) => {
              setValue(e.target.value.replace(/[^\d]/g, ""));
              if (errorText) setErrorText("");
            }}
            placeholder="输入要跳转的集数"
            className="h-[40px] w-full rounded-full border border-white/[0.14] bg-[#22272E] px-[16px] text-[13px] text-[#F5F7FA] placeholder:text-white/[0.42] outline-none transition focus:border-white/[0.48]"
          />
          {errorText && (
            <p className="mt-2 px-2 text-[11.5px] text-[#FF5A5F]">{errorText}</p>
          )}
        </div>

        <div className="mt-[20px] flex items-center justify-center gap-[12px]">
          <button
            type="button"
            onClick={onClose}
            className="h-[36px] w-[84px] rounded-full border border-white/[0.12] bg-[#22272E] text-[13px] font-medium text-[#F5F7FA] transition hover:bg-[#2A313B]"
          >
            取消
          </button>
          <button
            type="submit"
            className="h-[36px] w-[84px] rounded-full bg-[#F5F7FA] text-[13px] font-semibold text-[#0E1318] transition hover:bg-white"
          >
            确定
          </button>
        </div>
      </form>
    </div>
  );
};
