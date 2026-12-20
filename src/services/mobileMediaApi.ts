import { invoke } from "@tauri-apps/api/core";

export const mobileMediaApi = {
  getBrightness(): Promise<number> {
    return invoke<number>("mobile_get_brightness");
  },

  setBrightness(value: number): Promise<number> {
    return invoke<number>("mobile_set_brightness", { value });
  },

  getVolume(): Promise<number> {
    return invoke<number>("mobile_get_volume");
  },

  setVolume(value: number): Promise<number> {
    return invoke<number>("mobile_set_volume", { value });
  },
};
