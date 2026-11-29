import { beforeEach, expect, it, vi } from "vitest";
import { clearUnseenFightResult, saveUnseenFightResult, takeUnseenFightResult } from "./unseenFightResult";

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});

it("hands an unopened reward back once", () => {
  saveUnseenFightResult(40, 4);
  expect(takeUnseenFightResult()).toMatchObject({ xp: 40, level: 4 });
  expect(takeUnseenFightResult()).toBeNull();
});

it("forgets a reward once Continue opened it, and an old one", () => {
  saveUnseenFightResult(25, null);
  clearUnseenFightResult();
  expect(takeUnseenFightResult()).toBeNull();
  saveUnseenFightResult(25, null);
  expect(takeUnseenFightResult(Date.now() + 8 * 24 * 60 * 60 * 1000)).toBeNull();
});

it("stores nothing for a round with no reward", () => {
  saveUnseenFightResult(0, null);
  expect(takeUnseenFightResult()).toBeNull();
});
