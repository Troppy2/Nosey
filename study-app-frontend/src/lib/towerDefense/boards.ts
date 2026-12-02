// Tower Defense boards: a 16 x 10 tile grid, roads as waypoint lists, the bowl and
// where towers may stand. Shapes are the approved design preview's
// (design-previews/tower-defense, section 3). Pure data and geometry, no DOM.

export const COLS = 16;
export const ROWS = 10;

export type Point = readonly [number, number];
export type BoardKey = "a" | "b" | "c";

export type BoardDef = {
  key: BoardKey;
  name: string;
  /** Each road is a waypoint list; the first point sits off the left edge (the den). */
  paths: readonly (readonly Point[])[];
  bowl: Point;
  /** Stone plots. Null = build on any free grass tile. */
  plots: readonly Point[] | null;
  /** [sprite, x, y]: scenery. Blocks building on open boards. */
  decor: readonly (readonly [string, number, number])[];
};

export const BOARDS: Record<BoardKey, BoardDef> = {
  a: {
    key: "a",
    name: "Open field",
    paths: [[[-1, 2], [3, 2], [3, 7], [8, 7], [8, 2], [12, 2], [12, 6], [14, 6]]],
    bowl: [15, 6],
    plots: null,
    decor: [["scene-tree", 0, 5], ["scene-tree", 6, 0], ["scene-tuft", 1, 8], ["scene-flower-white", 10, 8],
      ["scene-tree", 11, 9], ["scene-flower-gold", 15, 1]],
  },
  b: {
    key: "b",
    name: "Stone plots",
    paths: [[[-1, 2], [3, 2], [3, 7], [8, 7], [8, 2], [12, 2], [12, 6], [14, 6]]],
    bowl: [15, 6],
    plots: [[2, 1], [2, 6], [4, 3], [5, 5], [6, 4], [7, 8], [9, 1], [10, 4], [11, 3], [13, 4], [11, 7], [14, 8]],
    decor: [["scene-tree", 0, 5], ["scene-tree", 6, 0], ["scene-tuft", 1, 8], ["scene-flower-white", 4, 9],
      ["scene-flower-pink", 9, 9], ["scene-tuft", 14, 1], ["scene-flower-lilac", 15, 9], ["scene-tree", 0, 9],
      ["scene-tuft", 6, 2], ["scene-flower-gold", 10, 6], ["scene-tree", 13, 0], ["scene-flower-white", 15, 3]],
  },
  c: {
    key: "c",
    name: "Two roads",
    paths: [
      [[-1, 1], [6, 1], [6, 4], [11, 4], [11, 7], [14, 7]],
      [[-1, 8], [6, 8], [6, 4], [11, 4], [11, 7], [14, 7]],
    ],
    bowl: [15, 7],
    plots: [[3, 2], [3, 7], [5, 3], [7, 3], [5, 6], [7, 5], [9, 3], [9, 5], [10, 6], [12, 5], [13, 8], [12, 2]],
    decor: [["scene-tree", 1, 4], ["scene-tree", 2, 5], ["scene-tuft", 9, 0], ["scene-flower-pink", 13, 1],
      ["scene-tree", 9, 8], ["scene-flower-white", 15, 4], ["scene-tuft", 3, 9]],
  },
};

const key = (x: number, y: number) => `${x},${y}`;

/** Every on-grid tile a road covers. */
export function roadTiles(paths: BoardDef["paths"]): Set<string> {
  const set = new Set<string>();
  for (const way of paths) {
    for (let i = 0; i < way.length - 1; i += 1) {
      let [x, y] = way[i];
      const [x2, y2] = way[i + 1];
      const dx = Math.sign(x2 - x);
      const dy = Math.sign(y2 - y);
      while (x !== x2 || y !== y2) {
        if (x >= 0) set.add(key(x, y));
        x += dx;
        y += dy;
      }
      set.add(key(x2, y2));
    }
  }
  return set;
}

export function pathLength(way: readonly Point[]): number {
  let n = 0;
  for (let i = 0; i < way.length - 1; i += 1) {
    n += Math.abs(way[i + 1][0] - way[i][0]) + Math.abs(way[i + 1][1] - way[i][1]);
  }
  return n;
}

export type PathPos = { x: number; y: number; dx: number; dy: number };

/** Tile-centre position `d` tiles along a road (x, y in tile units, centre = +0.5). */
export function along(way: readonly Point[], d: number): PathPos {
  let rest = Math.max(0, d);
  for (let i = 0; i < way.length - 1; i += 1) {
    const [x1, y1] = way[i];
    const [x2, y2] = way[i + 1];
    const len = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    if (rest <= len) {
      const f = len === 0 ? 0 : rest / len;
      return { x: x1 + (x2 - x1) * f + 0.5, y: y1 + (y2 - y1) * f + 0.5, dx: Math.sign(x2 - x1), dy: Math.sign(y2 - y1) };
    }
    rest -= len;
  }
  const [x, y] = way[way.length - 1];
  return { x: x + 0.5, y: y + 0.5, dx: 1, dy: 0 };
}

export type BoardGeometry = {
  def: BoardDef;
  road: Set<string>;
  lengths: number[];
  blocked: Set<string>;
};

export function geometry(def: BoardDef): BoardGeometry {
  const road = roadTiles(def.paths);
  const blocked = new Set<string>();
  for (const [, x, y] of def.decor) blocked.add(key(x, y));
  blocked.add(key(def.bowl[0], def.bowl[1]));
  return { def, road, lengths: def.paths.map(pathLength), blocked };
}

/** Can a tower stand on this tile (ignoring towers already built)? */
export function isBuildable(g: BoardGeometry, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false;
  if (g.def.plots) return g.def.plots.some(([px, py]) => px === x && py === y);
  const k = key(x, y);
  return !g.road.has(k) && !g.blocked.has(k);
}

/** The last stretch of a road before the bowl, for the "slipped past here" mark. */
export function lastStretch(way: readonly Point[], tiles = 3): PathPos[] {
  const total = pathLength(way);
  const out: PathPos[] = [];
  for (let d = Math.max(0, total - tiles); d <= total; d += 0.5) out.push(along(way, d));
  return out;
}
