// Pre-made shapes for the scratch pad's shapes tray: basic shapes, system
// design parts, flowchart parts and notes. Every shape is built as ordinary ink
// strokes (flat point arrays drawn as straight segments), so a dropped shape
// moves, rotates, erases, undoes and saves exactly like handwriting, and Kojo
// reads it from the same picture of the pad. Pure and DOM-free, like
// shapeRecognize.ts, so it can be unit tested.

export type ShapeGroup = "basic" | "system" | "flow" | "notes";

export type ShapeId =
  | "rect" | "round" | "ellipse" | "diamond" | "triangle" | "hexagon" | "star" | "brace"
  | "line" | "arrow" | "double" | "curved" | "dashed"
  | "client" | "server" | "balancer" | "gateway" | "service" | "worker"
  | "database" | "cache" | "queue" | "blob" | "cdn" | "cloud"
  | "terminator" | "process" | "decision" | "io" | "document"
  | "text" | "sticky";

export type ShapeDef = {
  id: ShapeId;
  label: string;
  group: ShapeGroup;
  /** Dragged from one end to the other (a line), not from corner to corner. */
  linear?: boolean;
};

export const SHAPE_GROUPS: { id: ShapeGroup; label: string }[] = [
  { id: "basic", label: "Basic" },
  { id: "system", label: "System" },
  { id: "flow", label: "Flow" },
  { id: "notes", label: "Notes" },
];

export const SHAPES: ShapeDef[] = [
  { id: "rect", label: "Box", group: "basic" },
  { id: "round", label: "Rounded", group: "basic" },
  { id: "ellipse", label: "Circle", group: "basic" },
  { id: "diamond", label: "Diamond", group: "basic" },
  { id: "triangle", label: "Triangle", group: "basic" },
  { id: "hexagon", label: "Hexagon", group: "basic" },
  { id: "star", label: "Star", group: "basic" },
  { id: "brace", label: "Brace", group: "basic" },
  { id: "line", label: "Line", group: "basic", linear: true },
  { id: "arrow", label: "Arrow", group: "basic", linear: true },
  { id: "double", label: "Two way", group: "basic", linear: true },
  { id: "curved", label: "Curved", group: "basic", linear: true },
  { id: "dashed", label: "Async", group: "basic", linear: true },
  { id: "client", label: "Client", group: "system" },
  { id: "server", label: "Server", group: "system" },
  { id: "balancer", label: "Load balancer", group: "system" },
  { id: "gateway", label: "API gateway", group: "system" },
  { id: "service", label: "Service", group: "system" },
  { id: "worker", label: "Worker", group: "system" },
  { id: "database", label: "Database", group: "system" },
  { id: "cache", label: "Cache", group: "system" },
  { id: "queue", label: "Queue", group: "system" },
  { id: "blob", label: "Blob store", group: "system" },
  { id: "cdn", label: "CDN", group: "system" },
  { id: "cloud", label: "Cloud", group: "system" },
  { id: "terminator", label: "Start / end", group: "flow" },
  { id: "process", label: "Process", group: "flow" },
  { id: "decision", label: "Decision", group: "flow" },
  { id: "io", label: "Input / output", group: "flow" },
  { id: "document", label: "Document", group: "flow" },
  { id: "text", label: "Text label", group: "notes" },
  { id: "sticky", label: "Sticky note", group: "notes" },
];

export function shapeDef(id: ShapeId): ShapeDef {
  const def = SHAPES.find((s) => s.id === id);
  if (!def) throw new Error(`Unknown shape ${id}`);
  return def;
}

export type Pt = [number, number];

/** One stroke of a shape. `fill` strokes are wide translucent bands under the outline. */
export type ShapeStroke = { points: number[]; fill?: { color: string; width: number } };

type Part = { pts: Pt[]; dash?: boolean; fill?: { color: string; width: number } };

/** A shape never gets smaller than this on either side (logical units). */
export const MIN_SHAPE_SIDE = 24;
/** Size of a shape dropped with a tap instead of a drag. */
export const DEFAULT_SHAPE_SIZE: [number, number] = [170, 110];
export const STICKY_COLOR = "#ffe14d";

const TAU = Math.PI * 2;

function ellipse(cx: number, cy: number, rx: number, ry: number, a0 = 0, a1 = TAU, n = 40): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return out;
}

function roundRect(x: number, y: number, w: number, h: number, radius: number, n = 6): Pt[] {
  const r = Math.min(radius, w / 2, h / 2);
  const corners: [number, number, number][] = [
    [x + w - r, y + r, -Math.PI / 2],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
    [x + r, y + r, Math.PI],
  ];
  const out: Pt[] = [];
  for (const [cx, cy, a] of corners) {
    for (let i = 0; i <= n; i++) {
      const t = a + ((Math.PI / 2) * i) / n;
      out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  }
  out.push(out[0]);
  return out;
}

/** Points given as fractions of the box. */
function frac(w: number, h: number, pts: Pt[]): Pt[] {
  return pts.map(([x, y]) => [x * w, y * h]);
}

function chaikin(pts: Pt[], rounds = 3): Pt[] {
  let cur = pts;
  for (let k = 0; k < rounds; k++) {
    const next: Pt[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i];
      const b = cur[i + 1];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

function arrowHead(x0: number, y0: number, x1: number, y1: number, size: number): Pt[] {
  const a = Math.atan2(y1 - y0, x1 - x0);
  return [
    [x1 - size * Math.cos(a - 0.5), y1 - size * Math.sin(a - 0.5)],
    [x1, y1],
    [x1 - size * Math.cos(a + 0.5), y1 - size * Math.sin(a + 0.5)],
  ];
}

function headSize(x0: number, y0: number, x1: number, y1: number): number {
  return Math.max(10, Math.min(26, Math.hypot(x1 - x0, y1 - y0) * 0.22));
}

function box(id: ShapeId, w: number, h: number): Part[] {
  const dot = (cx: number, cy: number): Part => ({ pts: ellipse(cx, cy, 1.6, 1.6, 0, TAU, 8) });
  switch (id) {
    case "rect":
    case "process":
      return [{ pts: frac(w, h, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]) }];
    case "round":
      return [{ pts: roundRect(0, 0, w, h, Math.min(w, h) * 0.25) }];
    case "ellipse":
      return [{ pts: ellipse(w / 2, h / 2, w / 2, h / 2) }];
    case "diamond":
    case "decision":
      return [{ pts: frac(w, h, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0]]) }];
    case "triangle":
      return [{ pts: frac(w, h, [[0.5, 0], [1, 1], [0, 1], [0.5, 0]]) }];
    case "hexagon":
      return [{ pts: frac(w, h, [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5], [0.25, 0]]) }];
    case "star": {
      const pts: Pt[] = [];
      for (let i = 0; i <= 10; i++) {
        const r = i % 2 ? 0.4 : 1;
        const t = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([w / 2 + (w / 2) * r * Math.cos(t), h / 2 + (h / 2) * r * Math.sin(t)]);
      }
      return [{ pts }];
    }
    case "brace":
      return [{ pts: chaikin([[w, 0], [w * 0.45, 0], [w * 0.45, h * 0.42], [0, h * 0.5], [w * 0.45, h * 0.58], [w * 0.45, h], [w, h]]) }];
    case "client":
      return [
        { pts: ellipse(w / 2, h * 0.26, Math.min(w, h) * 0.2, Math.min(w, h) * 0.2) },
        { pts: ellipse(w / 2, h * 0.98, w * 0.4, h * 0.46, Math.PI, TAU) },
      ];
    case "server":
      return [
        { pts: roundRect(0, 0, w, h, 6) },
        { pts: [[0, h / 3], [w, h / 3]] },
        { pts: [[0, (h * 2) / 3], [w, (h * 2) / 3]] },
        dot(w * 0.14, h / 6),
        dot(w * 0.14, h / 2),
        dot(w * 0.14, (h * 5) / 6),
      ];
    case "balancer":
      return [
        { pts: roundRect(0, 0, w, h, 8) },
        { pts: [[w * 0.12, h / 2], [w * 0.42, h / 2]] },
        { pts: [[w * 0.42, h / 2], [w * 0.8, h * 0.28]] },
        { pts: [[w * 0.42, h / 2], [w * 0.8, h * 0.72]] },
        { pts: [[w * 0.42, h / 2], [w * 0.8, h / 2]] },
        { pts: arrowHead(w * 0.42, h / 2, w * 0.84, h * 0.28, 7) },
        { pts: arrowHead(w * 0.42, h / 2, w * 0.84, h * 0.72, 7) },
        { pts: arrowHead(w * 0.42, h / 2, w * 0.86, h / 2, 7) },
      ];
    case "gateway":
      return [
        { pts: roundRect(0, 0, w, h, 8) },
        { pts: [[w * 0.4, h * 0.18], [w * 0.4, h * 0.82]] },
        { pts: [[w * 0.1, h / 2], [w * 0.78, h / 2]] },
        { pts: arrowHead(w * 0.1, h / 2, w * 0.84, h / 2, 8) },
      ];
    case "service":
      return [{ pts: roundRect(0, 0, w, h, 8) }, { pts: [[0, h * 0.3], [w, h * 0.3]] }];
    case "worker": {
      const r = Math.min(w, h) / 2;
      const parts: Part[] = [
        { pts: ellipse(w / 2, h / 2, r * 0.7, r * 0.7) },
        { pts: ellipse(w / 2, h / 2, r * 0.28, r * 0.28, 0, TAU, 16) },
      ];
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        parts.push({ pts: [[w / 2 + r * 0.7 * Math.cos(a), h / 2 + r * 0.7 * Math.sin(a)], [w / 2 + r * Math.cos(a), h / 2 + r * Math.sin(a)]] });
      }
      return parts;
    }
    case "database": {
      const ry = Math.min(h * 0.16, w * 0.22);
      return [
        { pts: ellipse(w / 2, ry, w / 2, ry) },
        { pts: [[0, ry], [0, h - ry]] },
        { pts: [[w, ry], [w, h - ry]] },
        { pts: ellipse(w / 2, h - ry, w / 2, ry, 0, Math.PI) },
        { pts: ellipse(w / 2, h * 0.5, w / 2, ry, 0, Math.PI) },
      ];
    }
    case "cache":
      return [
        { pts: roundRect(0, 0, w, h, 8) },
        { pts: frac(w, h, [[0.56, 0.14], [0.3, 0.56], [0.48, 0.56], [0.42, 0.88], [0.7, 0.42], [0.52, 0.42], [0.56, 0.14]]) },
      ];
    case "queue":
      return [
        { pts: roundRect(0, 0, w, h, 6) },
        { pts: [[w * 0.25, 0], [w * 0.25, h]] },
        { pts: [[w * 0.5, 0], [w * 0.5, h]] },
        { pts: [[w * 0.75, 0], [w * 0.75, h]] },
      ];
    case "blob": {
      const ry = Math.min(h * 0.14, w * 0.2);
      return [
        { pts: ellipse(w / 2, ry, w / 2, ry) },
        { pts: [[0, ry], [w * 0.12, h - ry]] },
        { pts: [[w, ry], [w * 0.88, h - ry]] },
        { pts: ellipse(w / 2, h - ry, w * 0.38, ry, 0, Math.PI) },
      ];
    }
    case "cdn":
      return [
        { pts: ellipse(w / 2, h / 2, w / 2, h / 2) },
        { pts: ellipse(w / 2, h / 2, w * 0.2, h / 2) },
        { pts: [[0, h / 2], [w, h / 2]] },
        { pts: [[w * 0.09, h * 0.26], [w * 0.91, h * 0.26]] },
        { pts: [[w * 0.09, h * 0.74], [w * 0.91, h * 0.74]] },
      ];
    case "cloud": {
      const pts: Pt[] = [];
      for (let i = 0; i <= 80; i++) {
        const t = (TAU * i) / 80;
        const k = 0.8 + 0.2 * Math.abs(Math.sin(t * 3.5));
        pts.push([w / 2 + (w / 2) * k * Math.cos(t), h / 2 + (h / 2) * k * Math.sin(t)]);
      }
      return [{ pts }];
    }
    case "terminator":
      return [{ pts: roundRect(0, 0, w, h, h / 2, 10) }];
    case "io":
      return [{ pts: frac(w, h, [[0.2, 0], [1, 0], [0.8, 1], [0, 1], [0.2, 0]]) }];
    case "document": {
      const pts: Pt[] = [[0, 0], [w, 0], [w, h * 0.82]];
      for (let i = 1; i <= 24; i++) pts.push([w - (w * i) / 24, h * 0.82 - Math.sin((i / 24) * TAU) * h * 0.1]);
      pts.push([0, 0]);
      return [{ pts }];
    }
    case "sticky": {
      const parts: Part[] = [
        { pts: frac(w, h, [[0, 0], [1, 0], [1, 0.8], [0.8, 1], [0, 1], [0, 0]]) },
        { pts: frac(w, h, [[1, 0.8], [0.8, 0.8], [0.8, 1]]) },
      ];
      // A pale fill: a few wide highlighter bands, so the note reads as a note.
      const band = Math.max(8, h / 5);
      for (let y = band / 2; y < h; y += band) {
        parts.unshift({ pts: [[2, y], [w - 2, y]], fill: { color: STICKY_COLOR, width: band + 1 } });
      }
      return parts;
    }
    default:
      return [];
  }
}

function linear(id: ShapeId, x0: number, y0: number, x1: number, y1: number): Part[] {
  const size = headSize(x0, y0, x1, y1);
  switch (id) {
    case "line":
      return [{ pts: [[x0, y0], [x1, y1]] }];
    case "arrow":
      return [{ pts: [[x0, y0], [x1, y1]] }, { pts: arrowHead(x0, y0, x1, y1, size) }];
    case "double":
      return [{ pts: [[x0, y0], [x1, y1]] }, { pts: arrowHead(x0, y0, x1, y1, size) }, { pts: arrowHead(x1, y1, x0, y0, size) }];
    case "dashed":
      return [{ pts: [[x0, y0], [x1, y1]], dash: true }, { pts: arrowHead(x0, y0, x1, y1, size) }];
    case "curved": {
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const nx = -(y1 - y0) * 0.3;
      const ny = (x1 - x0) * 0.3;
      const pts: Pt[] = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const u = 1 - t;
        pts.push([u * u * x0 + 2 * u * t * (mx + nx) + t * t * x1, u * u * y0 + 2 * u * t * (my + ny) + t * t * y1]);
      }
      const q = pts[pts.length - 3];
      return [{ pts }, { pts: arrowHead(q[0], q[1], x1, y1, size) }];
    }
    default:
      return [];
  }
}

/** Chops a polyline into dashes, so a dashed line needs no dash support in the stroke format. */
export function dashPolyline(pts: Pt[], dash: number, gap: number): Pt[][] {
  const out: Pt[][] = [];
  let drawing = true;
  let left = dash;
  let current: Pt[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    let [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    let seg = Math.hypot(bx - ax, by - ay);
    while (seg > left) {
      const f = left / seg;
      const mx = ax + (bx - ax) * f;
      const my = ay + (by - ay) * f;
      if (drawing) {
        current.push([mx, my]);
        out.push(current);
      }
      drawing = !drawing;
      current = drawing ? [[mx, my]] : [];
      ax = mx;
      ay = my;
      seg -= left;
      left = drawing ? dash : gap;
    }
    left -= seg;
    if (drawing) current.push([bx, by]);
  }
  if (drawing && current.length > 1) out.push(current);
  return out;
}

function flatten(pts: Pt[]): number[] {
  const out: number[] = [];
  for (const [x, y] of pts) out.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  return out;
}

/**
 * The strokes of a shape dragged from `from` to `to` (logical units). A linear
 * shape follows the drag itself; every other shape fills the dragged box.
 * `width` is the pen width, which sets the dash length of an async arrow.
 */
export function buildShape(id: ShapeId, from: Pt, to: Pt, width = 2): ShapeStroke[] {
  const def = shapeDef(id);
  let parts: Part[];
  if (def.linear) {
    parts = linear(id, from[0], from[1], to[0], to[1]);
  } else {
    const x = Math.min(from[0], to[0]);
    const y = Math.min(from[1], to[1]);
    const w = Math.max(MIN_SHAPE_SIDE, Math.abs(to[0] - from[0]));
    const h = Math.max(MIN_SHAPE_SIDE, Math.abs(to[1] - from[1]));
    parts = box(id, w, h).map((p) => ({ ...p, pts: p.pts.map(([px, py]) => [px + x, py + y] as Pt) }));
  }
  const out: ShapeStroke[] = [];
  for (const part of parts) {
    if (part.dash) {
      const dash = Math.max(8, width * 4);
      for (const piece of dashPolyline(part.pts, dash, dash * 0.7)) out.push({ points: flatten(piece) });
    } else {
      out.push({ points: flatten(part.pts), fill: part.fill });
    }
  }
  return out;
}

/** A tapped (not dragged) drop: the default size, centred on the tap. A linear shape drops flat and level. */
export function dropCorners(id: ShapeId, center: Pt): [Pt, Pt] {
  const [w, h] = DEFAULT_SHAPE_SIZE;
  if (shapeDef(id).linear) return [[center[0] - w / 2, center[1]], [center[0] + w / 2, center[1]]];
  return [[center[0] - w / 2, center[1] - h / 2], [center[0] + w / 2, center[1] + h / 2]];
}

/** A small preview of a shape for its tray tile, as polylines in a `w` by `h` box (no padding). */
export function shapePreview(id: ShapeId, w: number, h: number): Pt[][] {
  if (id === "text") return [[[w * 0.15, h * 0.25], [w * 0.85, h * 0.25]], [[w / 2, h * 0.25], [w / 2, h * 0.85]]];
  const strokes = shapeDef(id).linear ? buildShape(id, [0, h], [w, 0], 1) : buildShape(id, [0, 0], [w, h], 1);
  return strokes.filter((s) => !s.fill).map((s) => {
    const pts: Pt[] = [];
    for (let i = 0; i + 1 < s.points.length; i += 2) pts.push([s.points[i], s.points[i + 1]]);
    return pts;
  });
}
