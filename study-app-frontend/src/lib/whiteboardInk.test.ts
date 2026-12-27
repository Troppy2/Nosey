import { describe, expect, it } from "vitest";

import type { WalkFrame } from "./types";
import { boardSeconds, handDrawn, inkFrames, isPlannedBoard, penAt, writeLabel } from "./whiteboardInk";

const label = (over: Partial<WalkFrame["labels"][number]> = {}) =>
  ({ x: 50, y: 20, text: "need", color: "ink", size: 3, w: 40, align: "middle", o: 1, ...over }) as WalkFrame["labels"][number];
const FRAMES: WalkFrame[] = [
  { say: "one", strokes: [{ points: [10, 10, 40, 10], color: "ink", o: 0 }], labels: [label({ until: 1 })] },
  { say: "two", strokes: [], labels: [label({ text: "7", o: 0 })] },
];

describe("whiteboard ink", () => {
  it("writes on the baseline it was given when there is room", () => {
    expect(writeLabel(label())).toMatchObject({ value: "need", x: 50, y: 20, fontSize: 5.25 });
  });

  it("moves the pen across the writing, left to right", () => {
    const { points } = inkFrames(FRAMES)[0].strokes[1];
    expect(points[0]).toBeLessThan(50);
    expect(points[points.length - 2]).toBeGreaterThan(50);
  });

  it("shrinks long text into its room", () => {
    const ink = writeLabel(label({ text: "a very long note", w: 10 }));
    expect(ink.width).toBeLessThanOrEqual(10.001);
    expect(ink.fontSize).toBeLessThan(5.25);
  });

  it("draws one stroke at a time, in order", () => {
    const [first] = inkFrames(FRAMES);
    expect(first.strokes[0].points[0]).toBe(10);
    first.strokes.slice(1).forEach((s, i) => expect(s.start).toBeGreaterThanOrEqual(first.strokes[i].start + first.strokes[i].dur));
  });

  it("rubs out before it writes, and finishes inside the frame", () => {
    const board = inkFrames(FRAMES);
    const early = penAt(board, 1, 0.1, 4);
    expect(early.eraseLeft).toBeGreaterThan(0);
    expect(early.time).toBe(0);
    for (const index of [0, 1]) {
      const dur = boardSeconds(FRAMES, index);
      expect(penAt(board, index, dur, dur).time).toBeGreaterThanOrEqual(board[index].inkTime);
    }
  });

  it("keeps the corners of a hand-drawn line and never strays far", () => {
    const bent = handDrawn([0, 10, 60, 10, 60, 40], 3);
    expect(bent.slice(0, 2)).toEqual([0, 10]);
    expect(bent.slice(-2)).toEqual([60, 40]);
    for (let i = 0; i < bent.length; i += 2) expect(Math.abs(bent[i + 1] - 10) < 0.4 || Math.abs(bent[i] - 60) < 0.4).toBe(true);
  });

  it("swipes a highlighter straight and wide, and keeps the pen for everything else", () => {
    const [frame] = inkFrames([{ say: "", labels: [], strokes: [{ points: [10, 10, 30, 10], color: "green", o: 0, w: 7, cap: "round" }, { points: [10, 20, 30, 20], color: "ink", o: 1 }] }]);
    expect(frame.strokes[0]).toMatchObject({ width: 7, marker: "round", points: [10, 10, 30, 10] });
    expect(frame.strokes[1]).toMatchObject({ width: 0.36, marker: undefined });
  });

  it("leaves lecture frames, which carry no sizes, to the older renderer", () => {
    expect(isPlannedBoard(FRAMES)).toBe(true);
    expect(isPlannedBoard([{ say: "", strokes: [], labels: [{ x: 1, y: 1, text: "a", color: "ink" }] }])).toBe(false);
  });
});
