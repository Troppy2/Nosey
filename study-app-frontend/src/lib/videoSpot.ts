import { useEffect, useRef } from "react";

import { scopeKey } from "./api";

/**
 * Where the user stopped in each video, per account on this device. One map holds
 * them all, so old ones can be dropped; the key names the player and the video
 * ("yt:<id>", "lecture:<slug>").
 */
const KEY = "nosey_video_spots";
const MAX_SPOTS = 200;
/** Stopping this close to either end is not worth coming back to: start from the top. */
const START_SECONDS = 3;
const END_SECONDS = 5;
const SAVE_EVERY_MS = 5_000;

type Spots = Record<string, { t: number; at: number }>;

function readSpots(): Spots {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(scopeKey(KEY)) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Spots) : {};
  } catch {
    return {};
  }
}

/** Seconds to resume from, or 0 when the video should start from the top. */
export function loadVideoSpot(video: string): number {
  const t = readSpots()[video]?.t;
  return typeof t === "number" && Number.isFinite(t) && t > 0 ? t : 0;
}

export function saveVideoSpot(video: string, seconds: number, duration = Infinity) {
  if (!Number.isFinite(seconds)) return;
  const spots = readSpots();
  delete spots[video];
  if (seconds >= START_SECONDS && seconds < duration - END_SECONDS) {
    spots[video] = { t: Math.round(seconds * 10) / 10, at: Date.now() };
  }
  const kept = Object.entries(spots).sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0)).slice(0, MAX_SPOTS);
  try {
    localStorage.setItem(scopeKey(KEY), JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* Storage blocked or full: the video still plays, it just starts from the top. */
  }
}

/**
 * Saves the spot while a video is on screen: every few seconds, when the tab is
 * hidden or closed, and when the player goes away. `read` returns null while there is
 * nothing to save. A video that never moved is never written, so a second tab with it
 * paused cannot overwrite the one being watched.
 */
export function useKeepVideoSpot(video: string, read: () => { seconds: number; duration?: number } | null) {
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    let last = loadVideoSpot(video);
    const save = () => {
      const now = readRef.current();
      if (!now || Math.abs(now.seconds - last) < 0.5) return;
      last = now.seconds;
      saveVideoSpot(video, now.seconds, now.duration);
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") save();
    };
    const timer = window.setInterval(save, SAVE_EVERY_MS);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", onHidden);
      save();
    };
  }, [video]);
}
