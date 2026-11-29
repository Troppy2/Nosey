import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatAway, skipAway, useAwayGaps } from "./awayClock";

const T0 = new Date("2026-11-29T12:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

it("moves a running clock's start and leaves a paused one alone", () => {
  expect(skipAway({ startedAt: 1000 }, 500)).toEqual({ startedAt: 1500 });
  expect(skipAway({ startedAt: null }, 500)).toEqual({ startedAt: null });
  expect(formatAway(90_000)).toBe("2 min");
  expect(formatAway(125 * 60_000)).toBe("2 h 5 min");
});

it("reports the time a tab was hidden", () => {
  const onGap = vi.fn();
  renderHook(() => useAwayGaps("k", T0, onGap));
  act(() => setVisibility("hidden"));
  vi.setSystemTime(T0 + 10 * 60_000);
  act(() => setVisibility("visible"));
  expect(onGap).toHaveBeenCalledWith(10 * 60_000);
});

it("reports the time since the clock was left, on coming back", () => {
  const first = renderHook(() => useAwayGaps("k", T0, vi.fn()));
  first.unmount();
  vi.setSystemTime(T0 + 8 * 3600_000);
  const onGap = vi.fn();
  const back = renderHook(() => useAwayGaps("k", T0, onGap));
  expect(onGap).toHaveBeenCalledWith(8 * 3600_000);
  expect(back.result.current.ready).toBe(true);
  expect(back.result.current.note).toBe(8 * 3600_000);
});

it("does not count a pause before Resume as time away", () => {
  const first = renderHook(() => useAwayGaps("k", T0, vi.fn()));
  first.unmount(); // paused: the hook stops with the clock
  vi.setSystemTime(T0 + 3600_000);
  const onGap = vi.fn();
  renderHook(() => useAwayGaps("k", T0 + 3600_000, onGap)); // Resume starts a new run now
  expect(onGap).not.toHaveBeenCalled();
});

it("treats a missed heartbeat as sleep", () => {
  const onGap = vi.fn();
  renderHook(() => useAwayGaps("k", T0, onGap));
  act(() => {
    vi.setSystemTime(T0 + 60 * 60_000);
    vi.advanceTimersByTime(1000);
  });
  expect(onGap).toHaveBeenCalledTimes(1);
  expect(onGap.mock.calls[0][0]).toBeGreaterThan(59 * 60_000);
});
