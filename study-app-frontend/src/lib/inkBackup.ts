// A local copy of scratch pad ink the server has not confirmed yet.
//
// Ink reaches the server on a debounce, and the last-chance save when a page
// closes is a keepalive request capped at 64KB, so a full page of ink can never
// ride it. Each pad writes its saved-format string here as soon as the pen
// rests, and clears it once the server has the same string. A backup that is
// still here on the next visit is therefore newer than the server's copy and
// wins on resume.
//
// Keys are scoped per user (scopeKey). Storage can be full or blocked: every
// call fails quietly, the server save still runs.
import { scopeKey } from "./api";

const PREFIX = "nosey_ink_backup_";

export function testInkKey(testId: number, questionId: number): string {
  return scopeKey(`${PREFIX}test_${testId}_${questionId}`);
}

export function practiceInkKey(moduleId: number, index: number): string {
  return scopeKey(`${PREFIX}practice_${moduleId}_${index}`);
}

export function backupInk(key: string, strokes: string): void {
  try {
    localStorage.setItem(key, strokes);
  } catch {
    // Quota or private mode: the server autosave is still the main copy.
  }
}

export function readInkBackup(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// Clears the backup, or only when it still holds `ifSaved` (newer ink drawn
// while the save was in flight must stay).
export function clearInkBackup(key: string, ifSaved?: string): void {
  try {
    if (ifSaved !== undefined && localStorage.getItem(key) !== ifSaved) return;
    localStorage.removeItem(key);
  } catch {
    // Nothing to clean up.
  }
}

// Every backup of one test, by question id.
export function testInkBackups(testId: number): Record<number, string> {
  const out: Record<number, string> = {};
  try {
    // scopeKey appends the user suffix ("_u12", or nothing signed out).
    const suffix = scopeKey("");
    const start = `${PREFIX}test_${testId}_`;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(start) || !key.endsWith(suffix)) continue;
      const qid = Number(key.slice(start.length, key.length - suffix.length));
      const value = localStorage.getItem(key);
      if (Number.isInteger(qid) && value) out[qid] = value;
    }
  } catch {
    // Storage unavailable: no backups.
  }
  return out;
}

export function clearTestInkBackups(testId: number): void {
  for (const qid of Object.keys(testInkBackups(testId))) clearInkBackup(testInkKey(testId, Number(qid)));
}
