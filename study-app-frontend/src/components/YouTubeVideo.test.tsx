import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadVideoSpot, saveVideoSpot } from "../lib/videoSpot";
import { YouTubeVideo } from "./YouTubeVideo";

vi.mock("../lib/api", () => ({ scopeKey: (key: string) => key }));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const frame = () => screen.getByTitle("Caching") as HTMLIFrameElement;
const startParam = () => new URL(frame().src).searchParams.get("start");

function report(info: object, from: { origin?: string; source?: Window | null } = {}) {
  window.dispatchEvent(new MessageEvent("message", {
    origin: from.origin ?? "https://www.youtube-nocookie.com",
    source: from.source === undefined ? frame().contentWindow : from.source,
    data: JSON.stringify({ event: "infoDelivery", info }),
  }));
}

describe("YouTubeVideo", () => {
  it("picks up where it was stopped", () => {
    const { unmount } = render(<YouTubeVideo videoId="abc" title="Caching" />);
    expect(startParam()).toBeNull();
    report({ playerState: 1, currentTime: 0, duration: 600 });
    report({ currentTime: 83.7 });
    unmount();
    render(<YouTubeVideo videoId="abc" title="Caching" />);
    expect(startParam()).toBe("83");
  });

  it("keeps the old spot when it is opened but not played, or an ad plays first", () => {
    saveVideoSpot("yt:abc", 200, 600);
    const { unmount } = render(<YouTubeVideo videoId="abc" title="Caching" />);
    report({ playerState: 5, currentTime: 0, duration: 600 });
    report({ playerState: 1, currentTime: 12 });
    unmount();
    expect(loadVideoSpot("yt:abc")).toBe(200);
  });

  it("starts over once it has been watched to the end", () => {
    saveVideoSpot("yt:abc", 200, 600);
    const { unmount } = render(<YouTubeVideo videoId="abc" title="Caching" />);
    report({ playerState: 1, currentTime: 200, duration: 600 });
    report({ playerState: 0, currentTime: 600 });
    unmount();
    expect(loadVideoSpot("yt:abc")).toBe(0);
  });

  it("ignores messages from anywhere but its own frame", () => {
    const { unmount } = render(<YouTubeVideo videoId="abc" title="Caching" />);
    report({ playerState: 1, currentTime: 90, duration: 600 }, { origin: "https://evil.example" });
    report({ playerState: 1, currentTime: 90, duration: 600 }, { source: window });
    unmount();
    expect(loadVideoSpot("yt:abc")).toBe(0);
  });

  it("loads the other video's own spot when the video changes", () => {
    saveVideoSpot("yt:b", 45, 600);
    const { rerender } = render(<YouTubeVideo videoId="a" title="Caching" />);
    report({ playerState: 1, currentTime: 70, duration: 600 });
    rerender(<YouTubeVideo videoId="b" title="Caching" />);
    expect(startParam()).toBe("45");
    expect(loadVideoSpot("yt:a")).toBe(70);
  });
});
