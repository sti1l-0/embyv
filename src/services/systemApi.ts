import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { SYSTEM_EVENTS } from "@/types";

export const systemApi = {
  updateBossKey(shortcut: string, enabled: boolean): Promise<boolean> {
    return invoke<boolean>("system_update_boss_key", { shortcut, enabled });
  },

  hideToTray(): Promise<void> {
    return invoke<void>("system_hide_to_tray");
  },

  restoreFromTray(): Promise<void> {
    return invoke<void>("system_restore_from_tray");
  },

  quitApp(): Promise<void> {
    return invoke<void>("system_quit_app");
  },

  onBossKeyTriggered(handler: () => void): Promise<UnlistenFn> {
    return listen(SYSTEM_EVENTS.BOSS_KEY_TRIGGERED, () => handler());
  },

  onTrayRestore(handler: () => void): Promise<UnlistenFn> {
    return listen(SYSTEM_EVENTS.TRAY_RESTORE, () => handler());
  },
};
