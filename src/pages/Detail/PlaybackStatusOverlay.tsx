import React, { useEffect, useState } from "react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  MonitorPlay,
  Settings,
  Square,
  X,
} from "lucide-react";
import { configApi, mpvApi } from "@/services";
import type {
  MpvDownloadProgressPayload,
  MpvSessionInfo,
  SettingsSectionKey,
} from "@/types";
import { isMpvNotFoundError, parseIpcError } from "./detailHelpers";

interface ActivePlaybackBannerProps {
  session: MpvSessionInfo | null;
  stopping?: boolean;
  onStop: () => void;
}

/**
 * Sleek floating status pill kept visible on the Detail page while `mpv` plays in its dedicated
 * `player-osd` Win32 Owned Overlay window.
 */
export const ActivePlaybackBanner: React.FC<ActivePlaybackBannerProps> = ({
  session,
  stopping = false,
  onStop,
}) => {
  if (!session) return null;

  const handleFocusPlayer = async () => {
    try {
      await mpvApi.focusOsd();
      return;
    } catch {
      // Fallback to direct Tauri window API if command is unavailable
    }
    try {
      const osdWin = await WebviewWindow.getByLabel("player-osd");
      if (osdWin) {
        await osdWin.unminimize().catch(() => undefined);
        await osdWin.show().catch(() => undefined);
        await osdWin.setFocus().catch(() => undefined);
      }
    } catch {
      // Safe no-op in browser preview
    }
  };

  return (
    <div className="fixed bottom-6 right-7 z-40 flex items-center gap-3 rounded-full border border-white/[0.16] bg-[#161C24]/92 py-2 pl-4 pr-2.5 text-[13px] text-[#F5F7FA] shadow-[0_14px_36px_rgba(0,0,0,0.58)] backdrop-blur-2xl">
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#52B54B] opacity-75" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#52B54B]" />
      </span>

      <div className="flex max-w-[260px] flex-col leading-tight">
        <span className="truncate font-medium text-[#F5F7FA]">
          正在 mpv 中播放…
        </span>
        <span className="truncate text-[11px] text-white/60">
          {session.subTitle ? `${session.title} · ${session.subTitle}` : session.title}
        </span>
      </div>

      <button
        type="button"
        onClick={() => void handleFocusPlayer()}
        className="inline-flex h-7 items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] px-3 text-[12px] font-medium text-white/90 transition hover:bg-white/[0.14]"
        title="聚焦播放窗口"
      >
        <ExternalLink className="h-3 w-3" />
        聚焦窗口
      </button>

      <button
        type="button"
        disabled={stopping}
        onClick={onStop}
        className="inline-flex h-7 items-center gap-1 rounded-full bg-[#FF5A5F]/90 px-3 text-[12px] font-medium text-white transition hover:bg-[#FF5A5F] disabled:opacity-50"
        title="停止播放并同步进度"
      >
        <Square className="h-2.5 w-2.5 fill-current" />
        停止
      </button>
    </div>
  );
};

export interface PlaybackErrorModalState {
  code: string;
  message: string;
}

interface PlaybackErrorModalProps {
  error: PlaybackErrorModalState | null;
  onClose: () => void;
  onOpenSettings: (section: SettingsSectionKey) => void;
}

function formatDownloadMb(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0.0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Actionable dark modal shown when `mpvApi.play` fails with `MPV_NOT_FOUND` or `mpv://error` arrives,
 * featuring an inline one-click `mpv.exe` Auto-Download Wizard (`DESIGN_SPEC_ITER2.md` §6.2).
 */
export const PlaybackErrorModal: React.FC<PlaybackErrorModalProps> = ({
  error,
  onClose,
  onOpenSettings,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<MpvDownloadProgressPayload | null>(null);
  const [installDonePath, setInstallDonePath] = useState<string | null>(null);

  useEffect(() => {
    if (!error) {
      setDownloading(false);
      setProgress(null);
      setInstallDonePath(null);
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;

    void configApi
      .onMpvDownloadProgress((payload) => {
        if (disposed) return;
        setProgress(payload);
        if (payload.stage === "done") {
          setDownloading(false);
        } else if (payload.stage === "error") {
          setDownloading(false);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [error]);

  if (!error) return null;

  const mpvMissing = isMpvNotFoundError(error.code, error.message);

  const handleAutoDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setInstallDonePath(null);
    setProgress({
      stage: "fetching_release",
      downloadedBytes: 0,
      message: "正在获取最新 mpv Windows x64 版本信息…",
    });

    try {
      const detected = await configApi.downloadMpv();
      setDownloading(false);
      if (detected.found && detected.resolvedPath) {
        setInstallDonePath(detected.resolvedPath);
        setProgress({
          stage: "done",
          downloadedBytes: progress?.downloadedBytes ?? 0,
          percent: 100,
          message: "mpv 内核安装完成，现在可直接关闭弹窗并点击播放！",
        });
      }
    } catch (err) {
      const parsed = parseIpcError(err);
      setDownloading(false);
      setProgress({
        stage: "error",
        downloadedBytes: 0,
        message: parsed.message || "自动下载 mpv 失败，请检查网络或前往设置手动指定",
      });
    }
  };

  const isIndeterminate =
    progress?.stage === "fetching_release" || progress?.stage === "extracting";
  const pct =
    typeof progress?.percent === "number"
      ? Math.min(100, Math.max(0, progress.percent))
      : progress?.totalBytes && progress.totalBytes > 0
        ? Math.min(100, (progress.downloadedBytes / progress.totalBytes) * 100)
        : 0;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 px-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !downloading) onClose();
      }}
    >
      <div className="w-full max-w-[476px] rounded-[20px] border border-white/[0.12] bg-[#161B22] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.68)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FF5A5F]/15 text-[#FF5A5F]">
              {mpvMissing ? (
                <MonitorPlay className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="text-[17px] font-bold leading-snug text-[#F5F7FA]">
                {mpvMissing ? "未检测到 mpv 播放器" : "启动播放失败"}
              </h3>
              <p className="mt-0.5 text-[11.5px] text-white/50">
                错误代码: {error.code || "PLAYBACK_ERROR"}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/75 transition hover:bg-[#2A313B] hover:text-white disabled:opacity-40"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-[13px] leading-[1.65] text-white/[0.82]">
          {error.message}
        </p>

        {mpvMissing && !progress && (
          <div className="mt-3 rounded-[12px] border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-[12px] leading-[1.55] text-white/60">
            可点击下方按钮一键自动下载并配置官方 Windows x64 版{" "}
            <code className="text-white/90">mpv.exe</code>，或前往设置手动指定本机路径。
          </div>
        )}

        {/* Inline Auto-Download Progress Panel (`DESIGN_SPEC_ITER2.md` §6.2) */}
        {progress && (
          <div className="mt-3.5 rounded-[12px] border border-white/[0.10] bg-[#0B1118]/75 px-4 py-3">
            <div className="flex items-center justify-between gap-2 text-[12.5px]">
              <div className="flex min-w-0 items-center gap-2">
                {progress.stage === "done" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#52B54B]" />
                ) : progress.stage === "error" ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#FF5A5F]" />
                ) : (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#F5F7FA]" />
                )}
                <span className="truncate text-white/90">{progress.message}</span>
              </div>

              {progress.stage === "downloading" && (
                <span className="shrink-0 font-semibold text-[#F5F7FA] [font-variant-numeric:tabular-nums]">
                  {pct > 0 ? `${Math.round(pct)}%` : formatDownloadMb(progress.downloadedBytes)}
                </span>
              )}
            </div>

            {progress.stage === "downloading" && progress.downloadedBytes > 0 && (
              <div className="mt-1 text-[11px] text-white/55 [font-variant-numeric:tabular-nums]">
                已下载 {formatDownloadMb(progress.downloadedBytes)}
                {progress.totalBytes ? ` / ${formatDownloadMb(progress.totalBytes)}` : ""}
              </div>
            )}

            {progress.stage !== "error" && (
              <div className="mt-2 h-[6px] w-full overflow-hidden rounded-full bg-[#262D36]">
                {isIndeterminate ? (
                  <div className="h-full w-2/5 animate-pulse rounded-full bg-[#F5F7FA]" />
                ) : (
                  <div
                    className="h-full rounded-full bg-[#F5F7FA] transition-[width] duration-150 ease-linear"
                    style={{ width: `${progress.stage === "done" ? 100 : pct}%` }}
                  />
                )}
              </div>
            )}

            {installDonePath && (
              <div className="mt-1.5 truncate font-mono text-[11px] text-[#7EE276]">
                已就绪: {installDonePath}
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={downloading}
            onClick={onClose}
            className="h-[38px] rounded-full border border-white/[0.12] bg-[#22272E] px-4 text-[13px] font-medium text-[#F5F7FA] transition hover:bg-[#2A313B] disabled:opacity-40"
          >
            {installDonePath ? "完成并返回播放" : "关闭"}
          </button>

          {mpvMissing ? (
            <>
              <button
                type="button"
                disabled={downloading}
                onClick={() => {
                  onClose();
                  onOpenSettings("external_player");
                }}
                className="inline-flex h-[38px] items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#22272E] px-4 text-[13px] font-medium text-[#F5F7FA] transition hover:bg-[#2A313B] disabled:opacity-40"
              >
                <Settings className="h-3.5 w-3.5" />
                前往设置手动指定
              </button>

              {!installDonePath && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleAutoDownload()}
                  className="inline-flex h-[38px] items-center gap-1.5 rounded-full bg-[#F5F7FA] px-5 text-[13px] font-semibold text-[#0E1318] transition hover:bg-white disabled:opacity-60"
                >
                  {downloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>{downloading ? "正在下载安装…" : "一键下载内置 mpv"}</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings("playback");
              }}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-full bg-[#F5F7FA] px-5 text-[13px] font-semibold text-[#0E1318] transition hover:bg-white"
            >
              <Settings className="h-3.5 w-3.5" />
              前往播放设置
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
