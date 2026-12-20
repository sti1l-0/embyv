import type { ExternalSubtitleTrack, MpvPlaylistEntry } from "@/types";

export interface MobilePlayerSession {
  sessionId: string;
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  streamUrl: string;
  title: string;
  subTitle?: string;
  year?: number;
  startPositionSec: number;
  durationSec?: number;
  externalSubtitles?: ExternalSubtitleTrack[];
  defaultSubtitleIndex?: number | null;
  playlistQueue?: MpvPlaylistEntry[];
  initialPlaylistIndex?: number;
}

type Listener = (session: MobilePlayerSession | null) => void;

let currentSession: MobilePlayerSession | null = null;
const listeners = new Set<Listener>();

export const mobilePlayerBus = {
  getSession(): MobilePlayerSession | null {
    return currentSession;
  },

  open(session: MobilePlayerSession): void {
    currentSession = session;
    listeners.forEach((fn) => fn(currentSession));
  },

  close(): void {
    currentSession = null;
    listeners.forEach((fn) => fn(null));
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
