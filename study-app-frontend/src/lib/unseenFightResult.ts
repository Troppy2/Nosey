import { useEffect } from "react";
import { scopeKey } from "./api";
import { toast } from "./toast";

/** A settled fight round whose rewards modal was never opened (the user left the editor
    before Continue). The XP is already saved server-side; this only drives a toast on the
    next Pattern Trails page, so the reward is not silently lost. */
type Unseen = { xp: number; level: number | null; at: number };

const KEY = "nosey_pt_unseen_result";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function saveUnseenFightResult(xp: number, level: number | null): void {
  try {
    if (xp <= 0 && level == null) localStorage.removeItem(scopeKey(KEY));
    else localStorage.setItem(scopeKey(KEY), JSON.stringify({ xp, level, at: Date.now() } satisfies Unseen));
  } catch {
    /* storage blocked: the toast is a nicety */
  }
}

export function clearUnseenFightResult(): void {
  try {
    localStorage.removeItem(scopeKey(KEY));
  } catch {
    /* ignore */
  }
}

export function takeUnseenFightResult(now = Date.now()): Unseen | null {
  try {
    const raw = localStorage.getItem(scopeKey(KEY));
    localStorage.removeItem(scopeKey(KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Unseen>;
    if (typeof parsed.xp !== "number" || typeof parsed.at !== "number" || now - parsed.at > MAX_AGE_MS) return null;
    return { xp: parsed.xp, level: typeof parsed.level === "number" ? parsed.level : null, at: parsed.at };
  } catch {
    return null;
  }
}

/** Shows the unopened reward once, on a Pattern Trails page. */
export function useUnseenFightToast(): void {
  useEffect(() => {
    const unseen = takeUnseenFightResult();
    if (!unseen) return;
    const title = unseen.xp > 0 ? `+${unseen.xp} XP from your last round` : "Your last round is saved";
    toast.success(title, unseen.level != null ? `You reached level ${unseen.level}.` : undefined);
  }, []);
}
