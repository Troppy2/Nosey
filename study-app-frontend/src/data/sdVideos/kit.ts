import type { BoardPart, BoardStep } from "../../lib/sdBoard";
import type { WalkInk } from "../../lib/types";
import type { SdVideoScene } from "./types";

// Shorthand for writing a video. Boards use a grid of 4 columns and 3 rows, so boxes
// line up and arrows find their own way: say what connects, never where it goes.

const BOX = { w: 19.4, h: 11 };
const boxAt = (col: number, row: number) => ({ x: 1 + col * 26.2, y: 2 + row * 19 });

type Node = { node: string; text: string; col: number; row: number; color?: WalkInk };
type Link = { link: [string, string]; text?: string; color?: WalkInk };
type Note = { note: string; color?: WalkInk };
type Mark = Node | Link | Note;

export const node = (id: string, text: string, col: number, row: number, color?: WalkInk): Node => ({ node: id, text, col, row, color });
export const link = (from: string, to: string, text?: string, color?: WalkInk): Link => ({ link: [from, to], text, color });
/** One line along the foot of the board. A new one replaces the last. */
export const note = (text: string, color: WalkInk = "green"): Note => ({ note: text, color });

export const points = (title: string, ...rows: [point: string, say: string][]): SdVideoScene => ({
  type: "points", title, points: rows.map(([point, say]) => ({ point, say })),
});
export const listing = (label: string, ...rows: [line: string, say: string][]): SdVideoScene => ({
  type: "listing", label, lines: rows.map(([line, say]) => ({ line, say })),
});

export function board(...steps: [say: string, ...marks: Mark[]][]): SdVideoScene {
  const nodes = new Map<string, Node>();
  let foot: string | null = null;
  return {
    type: "board",
    steps: steps.map(([say, ...marks], index): BoardStep => {
      const erase: string[] = [];
      const add = marks.map((mark): BoardPart => {
        if ("node" in mark) {
          nodes.set(mark.node, mark);
          return { id: mark.node, kind: "box", ...boxAt(mark.col, mark.row), ...BOX, text: mark.text, color: mark.color };
        }
        if ("note" in mark) {
          if (foot) erase.push(foot);
          foot = `note-${index}`;
          return { id: foot, kind: "note", x: 50, y: 57, w: 98, text: mark.note, color: mark.color, align: "middle" };
        }
        const [from, to] = mark.link.map((id) => nodes.get(id));
        if (!from || !to) throw new Error(`Link to a box that is not on the board: ${mark.link.join(" to ")}`);
        return { id: `${mark.link.join(">")}`, kind: "arrow", ...edgeToEdge(from, to), text: mark.text, color: mark.color };
      });
      return { say, add, erase };
    }),
  };
}

/** The line between two box centres, cut where it leaves one box and enters the other. */
function edgeToEdge(a: Node, b: Node): { from: [number, number]; to: [number, number] } {
  const centre = (n: Node): [number, number] => [boxAt(n.col, n.row).x + BOX.w / 2, boxAt(n.col, n.row).y + BOX.h / 2];
  const [[ax, ay], [bx, by]] = [centre(a), centre(b)];
  const [dx, dy] = [bx - ax, by - ay];
  const cut = Math.min(dx ? BOX.w / 2 / Math.abs(dx) : Infinity, dy ? BOX.h / 2 / Math.abs(dy) : Infinity);
  return { from: [ax + dx * cut, ay + dy * cut], to: [bx - dx * cut, by - dy * cut] };
}
