import React from "react";
import type {
  Anime4kPreset,
  MpvPlayerState,
  MpvSessionInfo,
  MpvStatsSnapshot,
} from "@/types";
import { formatAnime4kFullName } from "./PlayerMenus";

interface PlayerStatsOverlayProps {
  stats: MpvStatsSnapshot | null;
  state: MpvPlayerState | null;
  session?: MpvSessionInfo | null;
  shaderPreset?: Anime4kPreset;
}

const STATS_TEXT_SHADOW =
  "-1px -1px 0 rgba(0,0,0,0.94), 1px -1px 0 rgba(0,0,0,0.94), -1px 1px 0 rgba(0,0,0,0.94), 1px 1px 0 rgba(0,0,0,0.94), 0 2px 6px rgba(0,0,0,0.88)";

function formatGiBOrMiB(bytes?: number): string {
  if (!bytes || bytes <= 0) return "—";
  const gib = bytes / (1024 * 1024 * 1024);
  if (gib >= 1) return `${gib.toFixed(3)} GiB`;
  const mib = bytes / (1024 * 1024);
  return `${mib.toFixed(2)} MiB`;
}

function formatCacheMiB(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0.00 MiB";
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatMbpsExact(bps?: number): string {
  if (!bps || bps <= 0) return "—";
  const mbps = bps / 1_000_000;
  if (mbps >= 0.1) return `${mbps.toFixed(3)} Mbps`;
  return `${(bps / 1_000).toFixed(1)} kbps`;
}

function formatAspectRatio(w?: number, h?: number): string {
  if (!w || !h || w <= 0 || h <= 0) return "";
  const ratio = w / h;
  if (Math.abs(ratio - 16 / 9) < 0.04) return `${ratio.toFixed(2)}:1 (16:9)`;
  if (Math.abs(ratio - 21 / 9) < 0.08) return `${ratio.toFixed(2)}:1 (21:9)`;
  if (Math.abs(ratio - 4 / 3) < 0.04) return `${ratio.toFixed(2)}:1 (4:3)`;
  return `${ratio.toFixed(2)}:1`;
}

/**
 * Top-Left Kernel Playback Diagnostics Overlay (`62_player_stats.png`)
 * CRITICAL: Renders pure crisp multi-pass outlined white text with ZERO opaque background box!
 */
export const PlayerStatsOverlay: React.FC<PlayerStatsOverlayProps> = ({
  stats,
  state,
  session,
  shaderPreset,
}) => {
  const effectivePreset: Anime4kPreset =
    shaderPreset ?? state?.shaderPreset ?? "off";
  const shaderBasenames = (stats?.activeShaders ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.split(/[\\/]/).pop() ?? s);
  const shaderSummaryText =
    shaderBasenames.length === 0
      ? effectivePreset === "off"
        ? "无 (关闭)"
        : "正在挂载着色器管线..."
      : shaderBasenames.length <= 2
        ? shaderBasenames.join(" -> ")
        : `${shaderBasenames[0]} + ${shaderBasenames.length - 1} more (${shaderBasenames.join(", ")})`;
  const fileLine =
    stats?.fileName ||
    (session?.mediaSourceId
      ? `original.mkv?MediaSourceId=${session.mediaSourceId}&PlaySessionId=${session.playSessionId}`
      : state?.title || "正在读取内核诊断信息...");

  const avDiff = stats?.avSyncDiff ?? 0;
  const avText = `${avDiff >= 0 ? "+" : ""}${avDiff.toFixed(5)}`;

  const outRes =
    stats && stats.outputWidth > 0 && stats.outputHeight > 0
      ? `${stats.outputWidth} x ${stats.outputHeight} ${formatAspectRatio(stats.outputWidth, stats.outputHeight)}`
      : "—";

  const vidRes =
    stats && stats.videoWidth > 0 && stats.videoHeight > 0
      ? `${stats.videoWidth} x ${stats.videoHeight} ${formatAspectRatio(stats.videoWidth, stats.videoHeight)}`
      : "—";

  return (
    <div
      style={{ textShadow: STATS_TEXT_SHADOW }}
      className="pointer-events-none fixed top-[20px] left-[24px] z-25 max-w-[78vw] font-mono text-[13.5px] leading-[1.44] text-white select-none"
    >
      {/* Group 1: File & Cache */}
      <div className="mb-2.5">
        <div className="break-all">
          <span className="font-bold">File:</span> {fileLine}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Size:</span> {formatGiBOrMiB(stats?.fileSize)}
          {"   "}
          <span className="font-bold">Format/Protocol:</span>{" "}
          {stats?.containerFormat || "mkv"}
          {stats?.protocol ? ` (${stats.protocol})` : ""}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Total Cache:</span>{" "}
          {formatCacheMiB(stats?.totalCacheBytes)} (
          {(stats?.cacheDurationSeconds ?? state?.bufferedSeconds ?? 0).toFixed(1)} sec)
        </div>
      </div>

      {/* Group 2: Display & Timing */}
      <div className="mb-2.5">
        <div>
          <span className="font-bold">Display:</span>{" "}
          {stats?.videoOutputDriver || "gpu-next"}{"   "}
          <span className="font-bold">Context:</span> {stats?.gpuApiContext || "d3d11"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">A-V:</span> {avText}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Refresh Rate:</span>{" "}
          {stats?.displayFps ? `${stats.displayFps.toFixed(3)} Hz` : "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Dropped Frames:</span>{" "}
          {stats?.decoderDroppedFrames ?? 0} (decoder){"  "}
          {stats?.droppedFrames ?? 0} (output)
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Resolution:</span> {outRes}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Format:</span> {stats?.pixelFormat || "—"}
          {"   "}
          <span className="font-bold">Levels:</span> {stats?.colorLevels || "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Colormatrix:</span> {stats?.colormatrix || "—"}
          {"   "}
          <span className="font-bold">Primaries:</span> {stats?.primaries || "—"}
          {"   "}
          <span className="font-bold">Transfer:</span> {stats?.gammaTransfer || "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Anime4K / Active Shaders:</span>{" "}
          [{formatAnime4kFullName(effectivePreset)}] ({shaderBasenames.length} loaded){" "}
          {shaderSummaryText}
        </div>
      </div>

      {/* Group 3: Video Stream */}
      <div className="mb-2.5">
        <div>
          <span className="font-bold">Video:</span> {stats?.videoCodec || "—"}
          {"   "}
          <span className="font-bold">HW:</span> {stats?.hwdecCurrent || "auto-safe"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Frame Rate:</span>{" "}
          {stats?.videoFps ? `${stats.videoFps.toFixed(3)} fps` : "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Resolution:</span> {vidRes}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Format:</span> {stats?.pixelFormat || "—"}
          {"   "}
          <span className="font-bold">Colormatrix:</span> {stats?.colormatrix || "—"}
          {"   "}
          <span className="font-bold">Primaries:</span> {stats?.primaries || "—"}
          {"   "}
          <span className="font-bold">Transfer:</span> {stats?.gammaTransfer || "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Bitrate:</span>{" "}
          {formatMbpsExact(stats?.videoBitrate ?? state?.videoBitrate)}
        </div>
      </div>

      {/* Group 4: Audio Stream */}
      <div>
        <div>
          <span className="font-bold">Audio:</span> {stats?.audioCodec || "—"}
          {"   "}
          <span className="font-bold">AO:</span> {stats?.audioOutputDriver || "wasapi"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Device:</span>{" "}
          {stats?.audioDevice || "Autoselect device"}
          {"   "}
          <span className="font-bold">AO Volume:</span>{" "}
          {Math.round(stats?.aoVolume ?? state?.volume ?? 100)}%
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Channels:</span> {stats?.audioChannels || "—"}
          {"   "}
          <span className="font-bold">Format:</span> {stats?.audioFormat || "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Sample Rate:</span>{" "}
          {stats?.audioSampleRate ? `${stats.audioSampleRate} Hz` : "—"}
        </div>
        <div className="pl-3.5">
          <span className="font-bold">Bitrate:</span>{" "}
          {formatMbpsExact(stats?.audioBitrate ?? state?.audioBitrate)}
        </div>
      </div>
    </div>
  );
};
