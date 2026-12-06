import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  CONFIG_EVENTS,
  type AppPathsInfo,
  type AppSettings,
  type MpvDetectionResult,
  type MpvDownloadProgressPayload,
  type PortableStatus,
} from "@/types";

export const configApi = {
  getSettings(): Promise<AppSettings> {
    return invoke<AppSettings>("config_get_settings");
  },

  saveSettings(settings: AppSettings): Promise<AppSettings> {
    return invoke<AppSettings>("config_save_settings", { settings });
  },

  resetSettings(): Promise<AppSettings> {
    return invoke<AppSettings>("config_reset_settings");
  },

  detectMpv(customPath?: string): Promise<MpvDetectionResult> {
    return invoke<MpvDetectionResult>("config_detect_mpv", {
      customPath: customPath ?? null,
    });
  },

  getPaths(): Promise<AppPathsInfo> {
    return invoke<AppPathsInfo>("config_get_paths");
  },

  openPortableConfig(): Promise<string> {
    return invoke<string>("config_open_portable_config");
  },

  downloadMpv(mirrorUrl?: string): Promise<MpvDetectionResult> {
    return invoke<MpvDetectionResult>("config_download_mpv", {
      mirrorUrl: mirrorUrl ?? null,
    });
  },

  getPortableStatus(): Promise<PortableStatus> {
    return invoke<PortableStatus>("config_get_portable_status");
  },

  setPortableMode(enabled: boolean): Promise<PortableStatus> {
    return invoke<PortableStatus>("config_set_portable_mode", { enabled });
  },

  onMpvDownloadProgress(
    handler: (payload: MpvDownloadProgressPayload) => void,
  ): Promise<UnlistenFn> {
    return listen<MpvDownloadProgressPayload>(
      CONFIG_EVENTS.MPV_DOWNLOAD_PROGRESS,
      (e) => handler(e.payload),
    );
  },

  onSettingsUpdated(
    handler: (settings: AppSettings) => void,
  ): Promise<UnlistenFn> {
    return listen<AppSettings>(CONFIG_EVENTS.SETTINGS_UPDATED, (e) =>
      handler(e.payload),
    );
  },
};
