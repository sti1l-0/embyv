import { clsx, type ClassValue } from "clsx";
import { EMBY_TICKS_PER_SECOND } from "@/types";

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

export function ticksToSeconds(ticks?: number | null): number {
  if (!ticks || ticks <= 0) return 0;
  return ticks / EMBY_TICKS_PER_SECOND;
}

export function secondsToTicks(seconds?: number | null): number {
  if (!seconds || seconds <= 0) return 0;
  return Math.round(seconds * EMBY_TICKS_PER_SECOND);
}

/** Formats seconds into `HH:MM:SS` or `MM:SS` (`55_player_fullscreen.png`, `26_series_detail_hero.png`) */
export function formatClockDuration(secondsInput?: number | null, forceHours = false): string {
  const total = Math.max(0, Math.floor(secondsInput ?? 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0 || forceHours) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/** Formats Emby `RunTimeTicks` into Chinese runtime text such as `139分25秒` (`17_movie_detail_hero.png`) */
export function formatChineseRuntime(ticks?: number | null): string {
  const totalSeconds = Math.floor(ticksToSeconds(ticks));
  if (totalSeconds <= 0) return "—";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}秒`;
  if (seconds === 0) return `${minutes}分钟`;
  return `${minutes}分${String(seconds).padStart(2, "0")}秒`;
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

export function formatBitrate(bps?: number | null): string {
  if (!bps || bps <= 0) return "—";
  const mbps = bps / 1_000_000;
  if (mbps >= 1) return `${mbps.toFixed(1)} Mbps`;
  const kbps = bps / 1_000;
  return `${kbps.toFixed(0)} Kbps`;
}
