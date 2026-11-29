import { useEffect, useRef, useState } from "react";

/**
 * Timers count only while you are on them (user, 2026-11-29). A running clock is
 * "away" when its page is hidden (other tab, minimized), when you leave it or close
 * the tab, and when the device sleeps with the page open. The clocks in Nosey read the
 * wall clock (startedAt + now), so being away is handled by moving the start forward
 * by the time away: `skipAway`.
 *
 * `useAwayGaps` finds the gaps:
 * - hidden -> visible: the hidden time.
 * - a heartbeat that misses (the laptop slept with the page open): the missed time.
 * - leaving or closing: the last time the page was seen is saved under `seenKey`, and
 *   the time since then is a gap when the clock is shown again.
 */

/** A missed heartbeat longer than this is sleep, not a slow tick. */
export const SLEEP_GAP_MS = 15_000;
/** Gaps at least this long show the "Paused while you were away" note. */
export const NOTE_MIN_MS = 30_000;
const NOTE_SHOW_MS = 8_000;
const BEAT_MS = 1_000;
const SAVE_EVERY_MS = 5_000;

/** Moves a running clock's start past `awayMs`, so the away time does not count. */
export function skipAway<T extends { startedAt: number | null }>(clock: T, awayMs: number): T {
  if (clock.startedAt == null || awayMs <= 0) return clock;
  return { ...clock, startedAt: clock.startedAt + awayMs };
}

function readSeen(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeSeen(key: string, at: number | null) {
  try {
    if (at == null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(at));
  } catch {
    /* Storage blocked: gaps are still caught while the page stays open. */
  }
}

/**
 * Calls `onGap(awayMs)` for every stretch the running clock was not being looked at.
 * `seenKey` (scoped per clock, e.g. per problem) keeps the last-seen time across
 * leaving and closing; null when the clock is not running. `since` is when the
 * clock's current run began: a saved last-seen time older than that (a pause, then
 * Resume) is not a gap. Returns `note`, the latest gap worth a note (>= NOTE_MIN_MS)
 * for a few seconds, and `ready`, false until the gap since the clock was last seen
 * has been reported (so a countdown is not judged at zero on its stale time).
 */
export function useAwayGaps(
  seenKey: string | null,
  since: number | null,
  onGap: (awayMs: number) => void,
): { note: number | null; ready: boolean } {
  const gapRef = useRef(onGap);
  gapRef.current = onGap;
  const sinceRef = useRef(since);
  sinceRef.current = since;
  const [note, setNote] = useState<number | null>(null);
  const [readyKey, setReadyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!seenKey) return;
    const key = seenKey;
    let last = Date.now();
    let hiddenAt: number | null = document.visibilityState === "hidden" ? last : null;
    let lastSave = 0;

    const report = (awayMs: number) => {
      if (awayMs <= 0) return;
      gapRef.current(awayMs);
      if (awayMs >= NOTE_MIN_MS) setNote(awayMs);
    };
    const save = (at: number) => {
      writeSeen(key, at);
      lastSave = at;
    };

    // Coming back to a clock that was left (or whose page was closed) while running.
    const seen = readSeen(key);
    const from = Math.max(seen ?? last, sinceRef.current ?? 0);
    if (last - from > SLEEP_GAP_MS) report(last - from);
    save(last);
    setReadyKey(key);

    const beat = window.setInterval(() => {
      if (hiddenAt != null) return;
      const now = Date.now();
      // The page was visible but nothing ran: the device slept. Keep one beat.
      if (now - last > SLEEP_GAP_MS) report(now - last - BEAT_MS);
      last = now;
      if (now - lastSave >= SAVE_EVERY_MS) save(now);
    }, BEAT_MS);

    const onVisibility = () => {
      const now = Date.now();
      if (document.visibilityState === "hidden") {
        hiddenAt = now;
        save(now);
      } else if (hiddenAt != null) {
        report(now - hiddenAt);
        hiddenAt = null;
        last = now;
        save(now);
      }
    };
    const onLeave = () => save(hiddenAt ?? Date.now());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onLeave);
      // Leaving the clock (navigating away, switching problem) or it stopped running.
      save(hiddenAt ?? Date.now());
    };
  }, [seenKey]);

  useEffect(() => {
    if (note == null) return;
    const id = window.setTimeout(() => setNote(null), NOTE_SHOW_MS);
    return () => window.clearTimeout(id);
  }, [note]);

  return { note, ready: !seenKey || readyKey === seenKey };
}

/** "3 min", "2 h 5 min": how long a clock was paused, for the away note. */
export function formatAway(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
