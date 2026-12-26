import { describe, expect, it } from "vitest";

import bankRaw from "../../../../study-app-backend/src/data/sd_mock_prompts.json?raw";
import { sdBoardFrames } from "../../lib/sdBoard";
import { buildSdTimeline, requiresBrowserVoice } from "../../lib/walkthroughTimeline";
import { writeLabel } from "../../lib/whiteboardInk";
import { SD_CONCEPTS } from "../systemDesign";
import { SD_VIDEO_IDS, hasSdVideo, loadSdVideo } from "./index";

const bank = JSON.parse(bankRaw) as Array<{ id: string }>;

it("only covers questions that exist", () => {
  const known = new Set([...bank.map((p) => p.id), ...SD_CONCEPTS.map((c) => c.id)]);
  expect(SD_VIDEO_IDS.filter((id) => !known.has(id))).toEqual([]);
  expect(hasSdVideo("constructor")).toBe(false);
});

describe.each(SD_VIDEO_IDS)("the %s video", (id) => {
  it("is short enough for Kojo's recorded voice, and every chapter plays", async () => {
    const timeline = buildSdTimeline(await loadSdVideo(id));
    expect(requiresBrowserVoice(timeline)).toBe(false);
    timeline.chapters.forEach((_, c) => expect(timeline.segments.some((s) => s.chapter === c)).toBe(true));
  });

  it("ends on the finished design", async () => {
    const video = await loadSdVideo(id);
    expect(video.chapters.slice(-1)[0].name).toBe("Full design");
    expect(buildSdTimeline(video).segments.slice(-1)[0].scene.type).toBe("ink");
  });

  it("keeps the board readable: on the board, full size, nothing written over", async () => {
    const video = await loadSdVideo(id);
    for (const scene of video.chapters.flatMap((c) => c.scenes)) {
      if (scene.type !== "board") continue;
      const frames = sdBoardFrames(scene.steps);
      const all = frames.flatMap((frame, from) => frame.labels.filter((l) => l.text).map((l) => {
        const ink = writeLabel(l);
        const left = l.align === "middle" ? ink.x - ink.width / 2 : ink.x;
        return { text: l.text, from, until: l.until ?? Infinity, left, right: left + ink.width, top: ink.y - (l.size ?? 3), bottom: ink.y, full: ink.fontSize >= (l.size ?? 3) * 1.75 - 0.001 };
      }));
      for (const frame of frames) for (const stroke of frame.strokes) {
        stroke.points.forEach((v, i) => expect(v >= 0 && v <= (i % 2 ? 60 : 100)).toBe(true));
      }
      expect(all.filter((a) => !a.full || a.left < 0 || a.right > 100 || a.bottom > 58).map((a) => a.text)).toEqual([]);
      const clashes = all.flatMap((a, i) => all.slice(i + 1)
        .filter((b) => a.from < b.until && b.from < a.until && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map((b) => `${a.text} / ${b.text}`));
      expect(clashes).toEqual([]);
      const ids = new Set<string>();
      for (const step of scene.steps) {
        (step.erase ?? []).forEach((e) => expect(ids.delete(e)).toBe(true));
        (step.add ?? []).forEach((p) => { expect(ids.has(p.id)).toBe(false); ids.add(p.id); });
      }
    }
  });
});
