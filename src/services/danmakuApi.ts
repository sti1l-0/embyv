import { invoke } from "@tauri-apps/api/core";
import type {
  DanmakuAutoMatchRequest,
  DanmakuLoadResult,
  DanmakuMatchCandidate,
  DanmakuRenderAssRequest,
} from "@/types";

export const danmakuApi = {
  autoMatch(request: DanmakuAutoMatchRequest): Promise<DanmakuLoadResult> {
    return invoke<DanmakuLoadResult>("danmaku_auto_match", { request });
  },

  search(keyword: string, episodeNumber?: number): Promise<DanmakuMatchCandidate[]> {
    return invoke<DanmakuMatchCandidate[]>("danmaku_search", {
      keyword,
      episodeNumber: episodeNumber ?? null,
    });
  },

  loadEpisode(options: {
    episodeId: number;
    animeTitle?: string;
    episodeTitle?: string;
    generateAssForMpv?: boolean;
  }): Promise<DanmakuLoadResult> {
    return invoke<DanmakuLoadResult>("danmaku_load_episode", {
      episodeId: options.episodeId,
      animeTitle: options.animeTitle ?? null,
      episodeTitle: options.episodeTitle ?? null,
      generateAssForMpv: options.generateAssForMpv ?? false,
    });
  },

  parseXml(xmlPath: string, generateAssForMpv = false): Promise<DanmakuLoadResult> {
    return invoke<DanmakuLoadResult>("danmaku_parse_xml", {
      xmlPath,
      generateAssForMpv,
    });
  },

  renderAss(request: DanmakuRenderAssRequest): Promise<string> {
    return invoke<string>("danmaku_render_ass", { request });
  },
};
