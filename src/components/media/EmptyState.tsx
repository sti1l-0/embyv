import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Settings,
  X,
} from "lucide-react";
import { configApi } from "@/services";
import { cn, formatBytes } from "@/lib/format";
import { useAppStore } from "@/stores/AppStore";
import type { MpvDetectionResult, MpvDownloadProgressPayload } from "@/types";

interface EmptyStateProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

/**
 * Centered Empty State (`03_favorites_empty.png`: "暂无数据" + optional "刷新" capsule)
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  title = "暂无数据",
  description,
  actionLabel,
  onAction,
  className = "",
}) => {
  return (
    <div
      className={`flex min-h-[360px] flex-col items-center justify-center px-6 py-16 text-center ${className}`}
    >
      <div className="text-[18px] font-bold tracking-tight text-[#F5F7FA]">{title}</div>
      {description && (
        <p className="mt-2 max-w-md text-[13px] leading-relaxed text-white/55">{description}</p>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex h-[36px] items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.08] px-7 text-[13px] font-medium text-[#F5F7FA] hover:border-white/[0.24] hover:bg-white/[0.13] transition"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

/**
 * Actionable error & one-click `mpv.exe` auto-download modal when `mpvApi.play` fails (`DESIGN_SPEC_ITER2.md` §6.2)
 */
export const MpvLaunchErrorModal: React.FC<{
  errorMessage: string | null;
  onClose: () => void;
}> = ({ errorMessage, onClose }) => {
  const { openSettings, settings, updateSettings } = useAppStore();

  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<MpvDownloadProgressPayload | null>(null);
  const [installedInfo, setInstalledInfo] = useState<MpvDetectionResult | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!errorMessage) {
      setDownloading(false);
      setProgress(null);
      setInstalledInfo(null);
      setDownloadError(null);
      return;
    }

    let unlisten: (() => void) | undefined;
    void configApi
      .onMpvDownloadProgress((payload) => {
        setProgress(payload);
        if (payload.stage === "error") {
          setDownloadError(payload.message);
          setDownloading(false);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      unlisten?.();
    };
  }, [errorMessage]);

  if (!errorMessage) return null;

  const handleAutoDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);
    setInstalledInfo(null);
    setProgress({
      stage: "fetching_release",
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      message: "正在获取 mpv 最新版本信息...",
    });

    try {
      const result = await configApi.downloadMpv();
      setInstalledInfo(result);
      if (result.resolvedPath) {
        await updateSettings({
          ...settings,
          player: {
            ...settings.player,
            mpvPath: result.resolvedPath,
          },
        });
      }
      setProgress((prev) => ({
        stage: "done",
        downloadedBytes: prev?.downloadedBytes ?? 0,
        totalBytes: prev?.totalBytes ?? null,
        percent: 100,
        message: "mpv 安装完成，现在可直接点击播放！",
        resolvedPath: result.resolvedPath,
      }));
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      setDownloadError(msg || "自动下载 mpv 失败，请检查网络连接或前往设置手动选择 mpv.exe");
    } finally {
      setDownloading(false);
    }
  };

  const isDone = progress?.stage === "done" || Boolean(installedInfo?.found);
  const isIndeterminate =
    downloading &&
    (progress?.stage === "fetching_release" ||
      progress?.stage === "extracting" ||
      typeof progress?.percent !== "number");

  const pct =
    typeof progress?.percent === "number"
      ? Math.min(100, Math.max(0, progress.percent))
      : isDone
        ? 100
        : 0;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !downloading) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] px-4"
    >
      <div className="w-[488px] max-w-full rounded-[20px] border border-white/[0.12] bg-[#161B22] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {isDone ? (
              <CheckCircle2 className="h-5 w-5 text-[#52B54B]" />
            ) : (
              <AlertCircle className="h-5 w-5 text-[#FF5A5F]" />
            )}
            <h3 className="text-[16px] font-bold text-[#F5F7FA]">
              {isDone ? "mpv 播放内核已就绪" : "无法启动 mpv 播放器"}
            </h3>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/70 hover:text-white disabled:opacity-40 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Initial Error or Completion Message */}
        {!isDone ? (
          <p className="mt-3 text-[13px] leading-relaxed text-white/70">{errorMessage}</p>
        ) : (
          <div className="mt-3.5 rounded-[12px] border border-[#52B54B]/30 bg-[#52B54B]/12 px-4 py-3 text-[13px] leading-relaxed text-[#7EE276]">
            <div className="font-semibold">mpv 安装完成，现在可直接点击播放！</div>
            {installedInfo?.resolvedPath && (
              <div className="mt-1 truncate font-mono text-[11.5px] text-white/70">
                {installedInfo.resolvedPath}
                {installedInfo.version ? ` (${installedInfo.version})` : ""}
              </div>
            )}
          </div>
        )}

        {/* Live Progress Panel (`DESIGN_SPEC_ITER2.md` §6.2) */}
        {(downloading || (progress && !isDone)) && (
          <div className="mt-4 rounded-[12px] border border-white/[0.10] bg-[#0B1118]/75 px-4 py-3">
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <div className="flex min-w-0 items-center gap-2 text-white/85">
                {downloading && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#F5F7FA]" />
                )}
                <span className="truncate">{progress?.message || "正在处理..."}</span>
              </div>
              {typeof progress?.percent === "number" && (
                <span className="shrink-0 font-semibold text-[#F5F7FA] tabular-nums">
                  {Math.round(pct)}%
                </span>
              )}
            </div>

            {progress && progress.downloadedBytes > 0 && (
              <div className="mt-1 text-[11px] text-white/50 tabular-nums">
                已下载 {formatBytes(progress.downloadedBytes)}
                {progress.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ""}
              </div>
            )}

            <div className="mt-2.5 h-[6px] w-full overflow-hidden rounded-full bg-[#262D36]">
              <div
                className={cn(
                  "h-full rounded-full bg-[#F5F7FA] transition-all duration-150",
                  isIndeterminate && "w-2/5 animate-pulse",
                )}
                style={isIndeterminate ? undefined : { width: `${Math.max(3, pct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Download Error */}
        {downloadError && (
          <div className="mt-3 rounded-[12px] border border-[#FF5A5F]/30 bg-[#FF5A5F]/14 px-3.5 py-2.5 text-xs leading-relaxed text-[#FF8084]">
            {downloadError}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          {isDone ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-[#F5F7FA] px-6 text-[13px] font-semibold text-[#0E1318] hover:bg-white transition"
            >
              <span>完成并关闭</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={downloading}
                onClick={() => {
                  onClose();
                  openSettings("external_player");
                }}
                className="inline-flex h-[36px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#22272E] px-4 text-[13px] font-medium text-[#F5F7FA] hover:bg-[#2B313A] disabled:opacity-45 transition"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>前往设置手动选择</span>
              </button>

              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleAutoDownload()}
                className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-[#F5F7FA] px-5 text-[13px] font-semibold text-[#0E1318] hover:bg-white disabled:opacity-60 transition"
              >
                {downloading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0E1318]" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>{downloading ? "正在自动配置..." : "一键自动下载并配置 mpv"}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
