import React from "react";
import { Check, ExternalLink, FileVideo, Music, Subtitles } from "lucide-react";
import { cn, formatBitrate } from "@/lib/format";
import type { EmbyItem, EmbyMediaSource, EmbyMediaStream } from "@/types";
import {
  buildExternalLinks,
  formatMediaSourceSubheader,
  openExternalSafe,
} from "./detailHelpers";

interface MediaInfoSectionProps {
  /** Item carrying Tags / Studios / ProviderIds (Movie or Series) */
  metadataItem: EmbyItem;
  /** Item carrying the active MediaSource (Movie or selected Episode) */
  mediaItem: EmbyItem;
  mediaSource?: EmbyMediaSource;
  selectedAudioIndex: number | null;
  selectedSubtitleIndex: number | null;
  onSelectAudio?: (index: number) => void;
  onSelectSubtitle?: (index: number) => void;
  onChipClick?: (keyword: string) => void;
}

interface KvRow {
  key: string;
  value: string;
}

function buildStreamKvRows(stream: EmbyMediaStream): KvRow[] {
  const rows: KvRow[] = [];
  const push = (key: string, val?: string | number | boolean | null) => {
    if (val === undefined || val === null || val === "") return;
    rows.push({ key, value: String(val) });
  };

  push("类型", stream.type);
  push("索引", stream.index);
  push("显示标题", stream.displayTitle || stream.title);

  if (stream.type === "Video") {
    push("编码器", stream.codec);
    if (stream.bitRate && stream.bitRate > 0) {
      push("码率", formatBitrate(stream.bitRate));
    }
    push("动态范围", stream.videoRange);
    push("位深度", stream.bitDepth);
    push("像素格式", stream.pixelFormat);
    push("宽度", stream.width);
    push("高度", stream.height);
    push("长宽比", stream.aspectRatio);
    if (stream.averageFrameRate || stream.realFrameRate) {
      const fps = stream.realFrameRate ?? stream.averageFrameRate ?? 0;
      push("帧率", Number(fps.toFixed(6)));
    }
    push("默认", String(Boolean(stream.isDefault)));
    push("外部", String(Boolean(stream.isExternal)));
  } else if (stream.type === "Audio") {
    push("编码器", stream.codec);
    if (stream.channelLayout) {
      push("声道", stream.channelLayout);
    } else if (stream.channels) {
      push("声道", `${stream.channels}`);
    }
    if (stream.sampleRate) {
      push("采样率", `${stream.sampleRate} Hz`);
    }
    push("位深度", stream.bitDepth);
    if (stream.bitRate && stream.bitRate > 0) {
      push("码率", formatBitrate(stream.bitRate));
    }
    push("语言", stream.language);
    push("默认", String(Boolean(stream.isDefault)));
    push("外部", String(Boolean(stream.isExternal)));
  } else if (stream.type === "Subtitle") {
    push("显示语言", stream.displayLanguage);
    push("语言", stream.language);
    push("编码器", stream.codec ? stream.codec.toUpperCase() : undefined);
    push("强制", stream.isForced ? "true" : undefined);
    push("默认", String(Boolean(stream.isDefault)));
    push("外部", String(Boolean(stream.isExternal)));
  }

  return rows;
}

/**
 * Renders Tags (`标签`), Studios (`工作室`), External Links (`外部链接`), and
 * Media Info Stream Cards (`20_movie_detail_media_info.png`) with `✓ 当前选择` badges.
 */
export const MediaInfoSection: React.FC<MediaInfoSectionProps> = ({
  metadataItem,
  mediaItem,
  mediaSource,
  selectedAudioIndex,
  selectedSubtitleIndex,
  onSelectAudio,
  onSelectSubtitle,
  onChipClick,
}) => {
  const tags = metadataItem.tags ?? [];
  const studios = metadataItem.studios ?? [];
  const externalLinks = buildExternalLinks(metadataItem);

  const visibleStreams = (mediaSource?.mediaStreams ?? []).filter(
    (s) => s.type === "Video" || s.type === "Audio" || s.type === "Subtitle",
  );
  const firstVideoIndex = visibleStreams.find((s) => s.type === "Video")?.index;
  const subheader = formatMediaSourceSubheader(mediaItem, mediaSource);

  return (
    <div className="relative z-10 pb-[56px]">
      {/* Tags */}
      {tags.length > 0 && (
        <section className="px-[44px] pt-[24px]">
          <h2 className="mb-[12px] text-[17px] font-bold leading-[1.35] text-[#F5F7FA]">
            标签
          </h2>
          <div className="flex flex-wrap gap-[10px]">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onChipClick?.(tag)}
                className="inline-flex h-[32px] items-center rounded-full border border-white/[0.12] bg-white/[0.03] px-[16px] text-[12.5px] text-[#F5F7FA] transition hover:border-white/[0.24] hover:bg-white/[0.08]"
              >
                {tag}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Studios */}
      {studios.length > 0 && (
        <section className="px-[44px] pt-[24px]">
          <h2 className="mb-[12px] text-[17px] font-bold leading-[1.35] text-[#F5F7FA]">
            工作室
          </h2>
          <div className="flex flex-wrap gap-[10px]">
            {studios.map((studio) => (
              <button
                key={studio}
                type="button"
                onClick={() => onChipClick?.(studio)}
                className="inline-flex h-[32px] items-center rounded-full border border-white/[0.12] bg-white/[0.03] px-[16px] text-[12.5px] text-[#F5F7FA] transition hover:border-white/[0.24] hover:bg-white/[0.08]"
              >
                {studio}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* External Links (`IMDb`, `TheMovieDb`, `TheTVDB`, `Trakt`) */}
      {externalLinks.length > 0 && (
        <section className="px-[44px] pt-[24px]">
          <h2 className="mb-[12px] text-[17px] font-bold leading-[1.35] text-[#F5F7FA]">
            外部链接
          </h2>
          <div className="flex flex-wrap gap-[10px]">
            {externalLinks.map((ext) => (
              <button
                key={`${ext.name}_${ext.url}`}
                type="button"
                onClick={() => void openExternalSafe(ext.url)}
                title={ext.url}
                className="inline-flex h-[32px] items-center gap-[6px] rounded-full border border-white/[0.12] bg-white/[0.03] px-[16px] text-[12.5px] text-[#F5F7FA] transition hover:border-white/[0.26] hover:bg-white/[0.08]"
              >
                <ExternalLink className="h-[13px] w-[13px] text-white/75" />
                <span>{ext.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Media Info Stream Cards (`20_movie_detail_media_info.png`) */}
      {mediaSource && visibleStreams.length > 0 && (
        <section className="px-[44px] pt-[28px]">
          <h2 className="text-[17px] font-bold leading-[1.35] text-[#F5F7FA]">
            媒体信息
          </h2>

          <div className="mt-[8px] text-[13.5px] font-medium text-[#F5F7FA]">
            {mediaSource.name || mediaItem.name}
          </div>

          {subheader && (
            <div className="mt-[4px] text-[11.5px] text-white/[0.62] [font-variant-numeric:tabular-nums]">
              {subheader}
            </div>
          )}

          <div className="mt-[14px] flex flex-wrap gap-[14px]">
            {visibleStreams.map((stream) => {
              const isSelected =
                (stream.type === "Video" && stream.index === firstVideoIndex) ||
                (stream.type === "Audio" && selectedAudioIndex === stream.index) ||
                (stream.type === "Subtitle" && selectedSubtitleIndex === stream.index);

              const clickable =
                (stream.type === "Audio" && Boolean(onSelectAudio)) ||
                (stream.type === "Subtitle" && Boolean(onSelectSubtitle));

              const kvRows = buildStreamKvRows(stream);

              const headerTitle =
                stream.type === "Video"
                  ? "视频"
                  : stream.type === "Audio"
                    ? "音频"
                    : "字幕";

              const HeaderIcon =
                stream.type === "Video"
                  ? FileVideo
                  : stream.type === "Audio"
                    ? Music
                    : Subtitles;

              return (
                <div
                  key={`${stream.type}_${stream.index}`}
                  onClick={() => {
                    if (stream.type === "Audio" && onSelectAudio) {
                      onSelectAudio(stream.index);
                    } else if (stream.type === "Subtitle" && onSelectSubtitle) {
                      onSelectSubtitle(stream.index);
                    }
                  }}
                  className={cn(
                    "flex min-h-[304px] w-[268px] flex-col rounded-[14px] border bg-white/[0.04] p-[16px] transition",
                    isSelected
                      ? "border-white/[0.18] bg-white/[0.055]"
                      : "border-white/[0.10]",
                    clickable && "cursor-pointer hover:border-white/[0.24] hover:bg-white/[0.065]",
                  )}
                >
                  <div className="mb-[12px] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-[#F5F7FA]">
                      <HeaderIcon className="h-[15px] w-[15px] text-white/80" />
                      <span>{headerTitle}</span>
                    </div>

                    {isSelected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.12] px-[8px] py-[2px] text-[10.5px] font-medium text-[#F5F7FA]">
                        <Check className="h-[11px] w-[11px]" strokeWidth={2.4} />
                        <span>当前选择</span>
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5 text-[12px] leading-[1.72] text-white/[0.85]">
                    {kvRows.map((row) => (
                      <div key={row.key} className="break-words">
                        <span className="text-white/[0.62]">{row.key}: </span>
                        <span>{row.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
