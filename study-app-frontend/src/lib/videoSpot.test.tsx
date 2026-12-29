import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadVideoSpot, saveVideoSpot, useKeepVideoSpot } from "./videoSpot";

let user = 1;
vi.mock("./api", () => ({ scopeKey: (key: string) => `${key}_u${user}` }));

beforeEach(() => {
  user = 1;
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("video spots", () => {
  it("remembers each video on its own, per account", () => {
    saveVideoSpot("yt:a", 42.26, 600);
    saveVideoSpot("lecture:b", 90, 600);
    expect(loadVideoSpot("yt:a")).toBe(42.3);
    expect(loadVideoSpot("lecture:b")).toBe(90);
    user = 2;
    expect(loadVideoSpot("yt:a")).toBe(0);
  });

  it("starts over after the end, and does not keep the first moments", () => {
    saveVideoSpot("yt:a", 300, 600);
    saveVideoSpot("yt:a", 597, 600);
    expect(loadVideoSpot("yt:a")).toBe(0);
    saveVideoSpot("yt:a", 300, 600);
    saveVideoSpot("yt:a", 1, 600);
    expect(loadVideoSpot("yt:a")).toBe(0);
  });

  it("drops the oldest once there are too many", () => {
    vi.useFakeTimers();
    for (let i = 0; i < 205; i += 1) {
      vi.setSystemTime(1_000 + i);
      saveVideoSpot(`yt:${i}`, 50, 600);
    }
    expect(loadVideoSpot("yt:4")).toBe(0);
    expect(loadVideoSpot("yt:5")).toBe(50);
    expect(loadVideoSpot("yt:204")).toBe(50);
  });

  it("survives blocked or broken storage", () => {
    localStorage.setItem("nosey_video_spots_u1", "not json");
    expect(loadVideoSpot("yt:a")).toBe(0);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(() => saveVideoSpot("yt:a", 50, 600)).not.toThrow();
    expect(loadVideoSpot("yt:a")).toBe(0);
  });
});

describe("useKeepVideoSpot", () => {
  it("saves while playing, when the page closes and when the player goes away", () => {
    vi.useFakeTimers();
    let seconds = 10;
    const { unmount } = renderHook(() => useKeepVideoSpot("yt:a", () => ({ seconds, duration: 600 })));
    vi.advanceTimersByTime(5_000);
    expect(loadVideoSpot("yt:a")).toBe(10);
    seconds = 20;
    window.dispatchEvent(new Event("pagehide"));
    expect(loadVideoSpot("yt:a")).toBe(20);
    seconds = 30;
    unmount();
    expect(loadVideoSpot("yt:a")).toBe(30);
  });

  it("never writes for a video that did not move, so another tab keeps its newer spot", () => {
    saveVideoSpot("yt:a", 100, 600);
    const { unmount } = renderHook(() => useKeepVideoSpot("yt:a", () => ({ seconds: 100, duration: 600 })));
    saveVideoSpot("yt:a", 250, 600);
    unmount();
    expect(loadVideoSpot("yt:a")).toBe(250);
  });
});
