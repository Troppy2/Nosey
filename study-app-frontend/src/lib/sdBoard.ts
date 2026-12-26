import type { WalkFrame, WalkInk } from "./types";

// The whiteboard of a System Design video. The script says which boxes, tables and
// arrows are on the board at each spoken line; this turns them into pen strokes in the
// same frame shape the KojoCode videos play. The board is 100 wide and 60 high.

type Point = [number, number];
type Base = { id: string; color?: WalkInk };
export type BoardPart =
  /** `text` may have two lines. Leave it empty to draw a box around something. */
  | (Base & { kind: "box"; x: number; y: number; w: number; h: number; text: string })
  /** A named table: one row per field, `mark` rows written in green. */
  | (Base & { kind: "table"; x: number; y: number; w: number; text: string; rows: string[]; mark?: string[] })
  /** `text` sits above the line, or below it with `under`. */
  | (Base & { kind: "arrow"; from: Point; to: Point; text?: string; under?: boolean })
  | (Base & { kind: "note"; x: number; y: number; w: number; text: string; align?: "start" | "middle" });
export type BoardStep = { say: string; add?: BoardPart[]; erase?: string[] };

export const TEXT = 2.3;
const HEAD = 2.4;
const ROW = 5.2;

type Stroke = WalkFrame["strokes"][number];
type Label = WalkFrame["labels"][number];

const rect = (x: number, y: number, w: number, h: number): number[] => [x, y, x + w, y, x + w, y + h, x, y + h, x, y];

function draw(part: BoardPart): { strokes: Stroke[]; labels: Label[] } {
  const color = part.color ?? "ink";
  const line = (points: number[]): Stroke => ({ points, color });
  switch (part.kind) {
    case "box": {
      const lines = part.text ? part.text.split("\n") : [];
      const middle = part.y + part.h / 2 + HEAD / 2;
      return {
        strokes: [line(rect(part.x, part.y, part.w, part.h))],
        labels: lines.map((text, i): Label => ({
          x: part.x + part.w / 2, y: middle + (i - (lines.length - 1) / 2) * (HEAD + 1.6), text, color, size: HEAD, w: part.w - 1.4, align: "middle",
        })),
      };
    }
    case "table": {
      const top = part.y + ROW + 1;
      return {
        strokes: [line(rect(part.x, part.y, part.w, ROW + 2 + part.rows.length * ROW)), line([part.x, top, part.x + part.w, top])],
        labels: [
          { x: part.x + part.w / 2, y: part.y + ROW - 0.6, text: part.text, color, size: HEAD, w: part.w - 2, align: "middle" },
          ...part.rows.map((text, i): Label => ({
            x: part.x + 1.5, y: top + (i + 1) * ROW - 1, text, color: part.mark?.includes(text) ? "green" : color, size: TEXT, w: part.w - 3, align: "start",
          })),
        ],
      };
    }
    case "arrow": {
      const [[x0, y0], [x1, y1]] = [part.from, part.to];
      const angle = Math.atan2(y1 - y0, x1 - x0);
      const tip = (turn: number): Point => [x1 + 1.5 * Math.cos(angle + turn), y1 + 1.5 * Math.sin(angle + turn)];
      // Beside a sloping line, above (or under) a flat one.
      const sloping = Math.abs(y1 - y0) > Math.abs(x1 - x0) / 8;
      const labels: Label[] = part.text
        ? [sloping
            ? { x: (x0 + x1) / 2 + 1.6, y: (y0 + y1) / 2 + ((x1 - x0) * (y1 - y0) < 0 ? 2.8 : x1 === x0 ? 1 : -0.8), text: part.text, color, size: TEXT, w: 20, align: "start" }
            : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (part.under ? TEXT + 1.6 : -1.2), text: part.text, color, size: TEXT, w: Math.abs(x1 - x0) - 1, align: "middle" }]
        : [];
      return { strokes: [line([x0, y0, x1, y1]), line([...tip(2.6), x1, y1, ...tip(-2.6)])], labels };
    }
    case "note":
      return { strokes: [], labels: [{ x: part.x, y: part.y, text: part.text, color, size: TEXT, w: part.w, align: part.align ?? "start" }] };
  }
}

export function sdBoardFrames(steps: BoardStep[]): WalkFrame[] {
  const live = new Map<string, Array<Stroke | Label>>();
  return steps.map((step, index) => {
    for (const id of step.erase ?? []) {
      live.get(id)?.forEach((mark) => (mark.until = index));
      live.delete(id);
    }
    const frame: WalkFrame = { say: step.say, clear: false, strokes: [], labels: [] };
    let order = 0;
    for (const part of step.add ?? []) {
      const { strokes, labels } = draw(part);
      const marks = [...strokes, ...labels];
      marks.forEach((mark) => (mark.o = order++));
      frame.strokes.push(...strokes);
      frame.labels.push(...labels);
      live.set(part.id, marks);
    }
    return frame;
  });
}
