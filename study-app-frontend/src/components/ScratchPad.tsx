import { Highlighter } from "lucide-react";
import { UndoIcon } from "../icons";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, MaximizeIcon, PencilIcon, RestoreIcon, TrashIcon } from "../icons";
import {
  PadToolRail,
  PAD_HIGHLIGHT_COLORS,
  PAD_MAX_PRESETS,
  type PadPreset,
  type PadPresetKind,
  type PadRailActions,
} from "./PadToolRail";
import { PadContextMenu, type PadMenuActions } from "./PadContextMenu";
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { evaluatePadMath, scopeKey } from "../lib/api";
import type { PadCalcResult } from "../lib/types";
import { PadCalcBar } from "./PadCalcBar";
import { buildShape, dropCorners, type ShapeId, type ShapeStroke } from "../lib/padShapes";
import { isTypingTarget, padOwnsPointer, padTakesKeys } from "../lib/padKeys";
import { restyleStrokes, selectionLook, type PadRestyle } from "../lib/padRestyle";
import { pickStrokeAt, selectInShape } from "../lib/padSelect";
import { decodeInk, encodeInk } from "../lib/inkCodec";
import { traceInk } from "../lib/inkTrace";
import {
  anchorCamera,
  baseScale,
  createInkFilter,
  filterInkBatch,
  fitCamera,
  viewWindow,
  visibleStrokes,
  windowNeedsMove,
  type Camera,
  type CanvasWindow,
  type InkFilter,
} from "../lib/inkView";
import { recognizeShape, type ShapeKind } from "../lib/shapeRecognize";
import {
  PASTE_TEXT_MAX_CHARS,
  PASTE_TEXT_MAX_WORDS,
  countWords,
  layoutTextAsInk,
  normalizeForPen,
} from "../lib/textToInk";
import { MarkdownContent } from "./MarkdownContent";
import { PracticeTypePanel } from "./PracticeTypePanel";
import { Button } from "./Button";
import KojoMascot from "./KojoMascot";
import "../styles/components/scratchpad-help.css";
import "../styles/components/scratchpad-header.css";
import "../styles/components/scratchpad-question.css";
import "../styles/components/scratchpad-camera.css";

// ── Stroke data model ───────────────────────────────────────────────────────
// Strokes live in a FIXED LOGICAL PAPER SPACE (not CSS pixels, not device
// pixels), so a drawing replays identically no matter how the modal is
// resized or which device's screen it is opened on. Points are a flat
// [x0,y0,x1,y1,...] array, not an array of {x,y} objects: measurably smaller
// once JSON-serialized (no repeated "x"/"y" keys), and combined with the RDP
// simplification below (which cuts POINT COUNT, a separate and larger win),
// this matters because the drawing now rides in the DB draft (STEM Scratch
// Pad feature), not just localStorage.
export const SCRATCH_PAD_LOGICAL_WIDTH = 1000;

export type Stroke = {
  points: number[]; // flat [x0,y0,x1,y1,...] in logical paper units
  // Optional look. Absent means the default pen, so drawings saved before pen
  // colors existed load unchanged. Short names: the strokes ride in the draft.
  c?: string; // CSS color
  w?: number; // line width in CSS pixels on a full-width pad at 100%; scales with the page
  h?: 1; // a highlighter stroke: wide, translucent, drawn under the ink
  p?: 1; // straight segments, not a spline: a snapped shape with sharp corners
};

export type ScratchPadData = {
  version: 1;
  strokes: Stroke[];
};

export type PaperStyle = "blank" | "lined" | "graph";

// Raised from 400: a traced photo of handwriting is a few hundred strokes.
const MAX_STROKES_PER_QUESTION = 1500;
// Generous on purpose: fast cursive with coalesced stylus samples can run to
// well over a thousand points in a single long stroke, and silently dropping
// the tail of a stroke is what makes writing transcribe as garbled.
const MAX_POINTS_PER_STROKE = 2400;
// Below this, a drawing is treated as empty (a stray dot from a resting palm,
// an accidental tap): no PNG is exported and no OCR call is made. See the
// "no ink, no cost" invariant in the STEM Scratch Pad design doc.
const MIN_INK_BBOX_AREA = 400; // logical units^2, e.g. a 20x20 mark

export function emptyScratchPad(): ScratchPadData {
  return { version: 1, strokes: [] };
}

// A stable empty value for render paths that need a placeholder every render.
// Calling emptyScratchPad() inline in JSX hands the pad a brand new strokes
// array on each parent render, which the pad reads as "the strokes changed
// outside of me" and adopts, wiping work in progress. Never mutate this.
export const EMPTY_SCRATCH_PAD: ScratchPadData = Object.freeze({
  version: 1,
  strokes: Object.freeze([]) as unknown as Stroke[],
}) as ScratchPadData;

// Reads a saved drawing in either format (lib/inkCodec). Corrupt or
// pre-format data loads as empty rather than throwing.
export function parseScratchPadJson(raw: string | null | undefined): ScratchPadData {
  const strokes = decodeInk(raw);
  return strokes ? { version: 1, strokes } : emptyScratchPad();
}

// The drawing as it is saved: the compact version 2 string (lib/inkCodec).
// Cached per strokes array: every edit makes a new array, and autosave, the
// local backup and the exit save all ask for the same page.
const serialized = new WeakMap<Stroke[], string>();
export function serializeScratchPad(data: ScratchPadData): string {
  let out = serialized.get(data.strokes);
  if (out === undefined) {
    out = encodeInk(data.strokes);
    serialized.set(data.strokes, out);
  }
  return out;
}

// Open pads hold their newest ink for NOTIFY_DELAY_MS before telling the host.
// A host saving on exit calls this first: React unmounts the host before the
// pad, and beforeunload fires before the pad's pagehide, so without it the
// last strokes never reach the save.
const openPadFlushers = new Set<() => void>();
export function flushScratchPads(): void {
  for (const flush of [...openPadFlushers]) flush();
}

// Ramer-Douglas-Peucker simplification, run on a stroke at pointerup. Cuts
// point count by roughly 60-80% on natural handwriting with no visible
// change, which matters now that strokes are persisted server-side in the
// draft attempt, not just held in memory.
function simplifyStroke(points: number[], epsilon = 1.2): number[] {
  const n = points.length / 2;
  if (n <= 2) return points;
  const pts: [number, number][] = [];
  for (let i = 0; i < points.length; i += 2) pts.push([points[i], points[i + 1]]);

  function perpendicularDistance(p: [number, number], a: [number, number], b: [number, number]): number {
    const [x, y] = p;
    const [x1, y1] = a;
    const [x2, y2] = b;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(x - x1, y - y1);
    const t = ((x - x1) * dx + (y - y1) * dy) / lenSq;
    const px = x1 + t * dx;
    const py = y1 + t * dy;
    return Math.hypot(x - px, y - py);
  }

  function rdp(start: number, end: number, keep: Set<number>) {
    let maxDist = 0;
    let maxIndex = -1;
    for (let i = start + 1; i < end; i++) {
      const dist = perpendicularDistance(pts[i], pts[start], pts[end]);
      if (dist > maxDist) {
        maxDist = dist;
        maxIndex = i;
      }
    }
    if (maxDist > epsilon && maxIndex !== -1) {
      rdp(start, maxIndex, keep);
      keep.add(maxIndex);
      rdp(maxIndex, end, keep);
    }
  }

  const keep = new Set<number>([0, pts.length - 1]);
  rdp(0, pts.length - 1, keep);
  const sortedIndices = [...keep].sort((a, b) => a - b);
  const out: number[] = [];
  for (const i of sortedIndices) {
    out.push(pts[i][0], pts[i][1]);
  }
  return out;
}

function strokeBounds(strokes: Stroke[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const stroke of strokes) {
    for (let i = 0; i < stroke.points.length; i += 2) {
      any = true;
      const x = stroke.points[i];
      const y = stroke.points[i + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return any ? { minX, minY, maxX, maxY } : null;
}

// True when there is nothing meaningfully drawn: zero strokes, or ink whose
// bounding box is too small to be real work (a stray dot, an accidental
// tap). Checked both here (client) and again server-side (STEM Scratch Pad
// design doc, "no ink, no cost"): the vision model must never be called for
// an unused pad, and this is the cheapest guard in the whole feature.
export function isScratchPadEmpty(data: ScratchPadData): boolean {
  // Highlighter strokes are not writing: a page that is only highlights is empty.
  const ink = data.strokes.filter((stroke) => !stroke.h);
  if (ink.length === 0) return true;
  const bounds = strokeBounds(ink);
  if (!bounds) return true;
  const area = (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
  return area < MIN_INK_BBOX_AREA;
}

// Renders the drawing onto a fresh offscreen canvas, white background, forced
// near-black ink, cropped to the ink bounding box with padding, scaled so the
// long edge is <=1568px (Claude's standard-tier resolution limit). Never
// touches the on-screen canvas's toDataURL: that canvas has alpha, and PNG
// alpha is composited unpredictably by vision models. Returns null when the
// pad is empty (see isScratchPadEmpty), so a caller never accidentally spends
// an OCR call on nothing.
export function exportScratchPadPng(data: ScratchPadData, options: { faithful?: boolean } = {}): string | null {
  if (isScratchPadEmpty(data)) return null;
  // The OCR image carries the writing only, in forced near-black: highlight
  // color and pen color must not change how handwriting is read. A faithful
  // render (copy as picture) keeps every stroke in its own color.
  const drawn = options.faithful ? data.strokes : data.strokes.filter((stroke) => !stroke.h);
  const bounds = strokeBounds(drawn);
  if (!bounds) return null;

  const padding = 24;
  const cropX = Math.max(0, bounds.minX - padding);
  const cropY = Math.max(0, bounds.minY - padding);
  const cropW = bounds.maxX - bounds.minX + padding * 2;
  const cropH = bounds.maxY - bounds.minY + padding * 2;

  // Strokes are vectors, so rendering the crop LARGER than its logical size is
  // a real resolution gain, not interpolation: it gives the OCR engine more
  // pixels per character. A few lines of work occupy only a few hundred
  // logical units, so without upscaling the image lands far under the engine's
  // budget and small marks (an exponent, a degree sign) transcribe badly.
  // Capped so a tiny crop does not blow up into a needlessly huge payload.
  const MAX_LONG_EDGE = 1568;
  const MAX_UPSCALE = 4;
  const scale = Math.min(MAX_UPSCALE, MAX_LONG_EDGE / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outW, outH);
  // Forced near-black regardless of the on-screen stroke color: a dark-theme
  // stroke composited onto this white background would otherwise be
  // invisible, producing a confidently blank transcription.
  ctx.strokeStyle = "#1a1a1a";
  ctx.lineWidth = Math.max(1.5, 2.5 * scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Translate the crop origin so the shared smoothing path can be reused, and
  // the engine reads the same curves the student saw rather than a faceted
  // polyline version of them.
  ctx.translate(-cropX * scale, -cropY * scale);
  if (options.faithful) {
    for (const stroke of drawn.filter((st) => st.h)) drawStroke(ctx, stroke, scale, scale, scale);
    for (const stroke of drawn.filter((st) => !st.h)) drawStroke(ctx, stroke, scale, scale, scale);
  } else {
    for (const stroke of drawn) drawSmoothPath(ctx, stroke.points, scale, scale, stroke.p === 1);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  const dataUrl = canvas.toDataURL("image/png");
  const comma = dataUrl.indexOf(",");
  return comma === -1 ? null : dataUrl.slice(comma + 1);
}

// ── The canvas itself: pointer capture, dpr, incremental painting ───────────

type CanvasSurfaceProps = {
  strokes: Stroke[];
  onStrokesChange: (strokes: Stroke[]) => void;
  paperStyle: PaperStyle;
  // Drag on the grips above and below the drawing area (pointer delta in px).
  onEdgeDrag?: (edge: "top" | "bottom", phase: "start" | "move" | "end", dy: number) => void;
  // Current pen or highlighter look, for annotating the question.
  onLookChange?: (look: StrokeLook) => void;
};

// The pad is an infinite sheet seen through a camera (lib/inkView): it pans
// and zooms in every direction and coordinates may be negative. A window wider
// than the base page shows MORE of the sheet instead of a bigger view: at 100%
// ink is drawn at no more than this many CSS pixels per logical unit.
const INK_SCALE = 0.75;
// The draft column holds the saved strokes (work_strokes max_length 200_000),
// measured as serializeScratchPad writes them.
const MAX_STROKES_JSON_CHARS = 180_000;
// Coordinates are kept to a tenth of a logical unit: indistinguishable on
// screen, and about a third the JSON of raw floats.
const COORD_PRECISION = 10;
// A stroke is simplified only to the extent the eye cannot see. The old 1.2
// removed enough points that the saved stroke visibly reshaped the moment the
// pen lifted, most noticeably on a wide pad where one unit is more pixels.
const SIMPLIFY_EPSILON = 0.4;
// A drawn stroke is simplified to within this many CSS px of what was on
// screen, whatever the zoom: a fixed logical epsilon reshaped strokes drawn
// zoomed in (one unit is several pixels there) when the pen lifted.
const SIMPLIFY_EPSILON_PX = 0.3;
// Smoothed samples closer than this (CSS px) to the last kept one add no
// shape, only micro-segments for the curve to wiggle through.
const MIN_SAMPLE_STEP_PX = 0.6;
// A tap with no movement is a dot this long (logical units): a decimal point,
// the dot of an i. Long enough that it survives rounding, too short to see.
const DOT_LENGTH = 0.1;
// The browser's predicted next pen position is drawn past the tip only while
// it is this short (CSS px) and heads the way the pen is already going.
const PREDICT_MAX_PX = 12;
// The parent (the whole test page) hears about edits this long after the last
// stroke, not after every one: re-rendering it per stroke is what stalled
// writing. The pad flushes on close and when the page is hidden.
const NOTIFY_DELAY_MS = 400;
// Nosey green (--green-dark in base.css); canvas cannot read CSS variables.
const SELECT_COLOR = "#718355";
const SELECT_PAD_PX = 6;
const HANDLE_PX = 5;
const HANDLE_HIT_PX = 16;
const HISTORY_LIMIT = 60;
const DUPLICATE_OFFSET = 24;
// Pasted text drawn as ink: pen-font units to page units (cap height ~24).
const PASTED_TEXT_SCALE = 1.15;
// What the pad's own Copy puts on the system clipboard, so a Ctrl+V of it
// means "paste the copied ink", never "draw this text".
const INK_CLIPBOARD_MARKER = "nosey-ink";

const DEFAULT_INK = "#26301f";
const DEFAULT_WIDTH = 2.4;
const PEN_WIDTH_RANGE: [number, number] = [1, 10];
const HIGHLIGHT_WIDTH_RANGE: [number, number] = [8, 32];
const HIGHLIGHT_COLORS = PAD_HIGHLIGHT_COLORS;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const HIGHLIGHT_WIDTH = 16;
const HIGHLIGHT_ALPHA = 0.38;
const LOOK_DEFAULTS = { ink: DEFAULT_INK, penWidth: DEFAULT_WIDTH, hlWidth: HIGHLIGHT_WIDTH };
// A right-button press that stays within this (CSS px) opens the menu. Past it
// the pen was writing with its side button held, and the stroke is kept.
const MENU_PRESS_SLOP_PX = 8;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
// The most backing pixels one canvas may have (iOS Safari refuses a canvas
// over 16.7M). Past it the canvases drop density (see viewWindow).
const MAX_CANVAS_PIXELS = 16_000_000;
// Extra CSS px the canvases cover beyond each side of the view, so a pan has
// room to run before they have to be moved and repainted.
const CANVAS_WINDOW_MARGIN_PX = 256;
// A continuous zoom (pinch, Ctrl+wheel) is shown as a GPU scale of the page and
// the canvases are rebuilt once, this long after the last zoom event.
const ZOOM_SETTLE_MS = 140;
// Resizing rebuilds the canvases in step with the edge, unless the last
// rebuild took longer than this (a very full page): then it waits until the
// resize has stopped.
const HEAVY_REBUILD_MS = 12;
const RESIZE_SETTLE_MS = 150;
// Below this zoom, strokes under LOD_MIN_PX on screen are not drawn at all.
const LOD_ZOOM = 0.3;
const LOD_MIN_PX = 0.75;
// The ruling in logical units: 32px lines and a 24px grid at 100% on a wide pad.
const PAPER_LINE_STEP = 32 / INK_SCALE;
const PAPER_GRID_STEP = 24 / INK_SCALE;
// --green-lightest in base.css; canvas cannot read CSS variables.
const PAPER_COLOR = "#e9f5db";
// The ruling fades out between these zooms, before it turns into a grey wash.
const PAPER_FADE_START = 0.4;
const PAPER_FADE_END = 0.25;
// Room left around the ink when the pad fits it to the view, CSS px.
const FIT_PAD_PX = 32;
const ERASER_MIN_PX = 6;
const ERASER_MAX_PX = 64;
const ERASER_DEFAULT_PX = 16;

// stroke: a whole stroke goes when touched. precise: only the part under the
// eraser goes and the stroke is split around the gap. highlight: like stroke,
// but touches nothing except highlighter strokes.
type EraseMode = "stroke" | "precise" | "highlight";

type PenPrefs = {
  color: string;
  width: number;
  hlColor: string;
  hlWidth: number;
  eraseMode: EraseMode;
  eraserPx: number;
  straighten: boolean;
  penPresets: PadPreset[];
  hlPresets: PadPreset[];
};

function clampNumber(value: unknown, [min, max]: [number, number], fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

function cleanPresets(raw: unknown, range: [number, number], fallback: PadPreset[]): PadPreset[] {
  if (!Array.isArray(raw)) return fallback;
  return raw
    .filter((p): p is PadPreset => !!p && typeof p.color === "string" && HEX_COLOR.test(p.color) && Number.isFinite(Number(p.width)))
    .map((p) => ({ color: p.color.toLowerCase(), width: clampNumber(p.width, range, range[0]) }))
    .slice(0, PAD_MAX_PRESETS);
}

function loadPenPrefs(): PenPrefs {
  const fallback: PenPrefs = {
    color: DEFAULT_INK,
    width: DEFAULT_WIDTH,
    hlColor: HIGHLIGHT_COLORS[0],
    hlWidth: HIGHLIGHT_WIDTH,
    eraseMode: "stroke",
    eraserPx: ERASER_DEFAULT_PX,
    straighten: false,
    penPresets: [{ color: DEFAULT_INK, width: 1.6 }, { color: "#1d4ed8", width: DEFAULT_WIDTH }],
    hlPresets: [{ color: HIGHLIGHT_COLORS[0], width: HIGHLIGHT_WIDTH }],
  };
  try {
    const raw = localStorage.getItem(scopeKey("nosey_scratchpad_pen"));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PenPrefs>;
    return {
      color: HEX_COLOR.test(parsed.color ?? "") ? (parsed.color as string).toLowerCase() : fallback.color,
      width: clampNumber(parsed.width, PEN_WIDTH_RANGE, fallback.width),
      hlColor: HEX_COLOR.test(parsed.hlColor ?? "") ? (parsed.hlColor as string).toLowerCase() : fallback.hlColor,
      hlWidth: clampNumber(parsed.hlWidth, HIGHLIGHT_WIDTH_RANGE, fallback.hlWidth),
      eraseMode: parsed.eraseMode === "precise" || parsed.eraseMode === "highlight" ? parsed.eraseMode : "stroke",
      eraserPx: Math.min(ERASER_MAX_PX, Math.max(ERASER_MIN_PX, Number(parsed.eraserPx) || ERASER_DEFAULT_PX)),
      straighten: parsed.straighten === true,
      penPresets: cleanPresets(parsed.penPresets, PEN_WIDTH_RANGE, fallback.penPresets),
      hlPresets: cleanPresets(parsed.hlPresets, HIGHLIGHT_WIDTH_RANGE, fallback.hlPresets),
    };
  } catch {
    return fallback;
  }
}

type Tool = "pen" | "highlight" | "erase" | "select" | "shapes";

// A shape drag shorter than this (screen px) is a tap, dropped at its default size.
const SHAPE_TAP_PX = 8;

// A shape as page strokes: fill bands lie under the outline as highlighter,
// the outline is straight-segment ink (shapes are already polylines).
function shapeStrokes(id: ShapeId, from: [number, number], to: [number, number], look: StrokeLook): Stroke[] {
  const width = look.w ?? DEFAULT_WIDTH;
  return buildShape(id, from, to, width).map((s: ShapeStroke): Stroke =>
    s.fill ? { points: s.points, h: 1, c: s.fill.color, w: Math.round(s.fill.width * INK_SCALE * 10) / 10 } : { points: s.points, ...look, p: 1 },
  );
}
type SelectMode = "lasso" | "box";

function ctxOf(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  // No `desynchronized` hint: it cuts pen latency a little, but on some
  // Windows GPU/driver combinations the whole canvas paints opaque black.
  return canvas ? canvas.getContext("2d") : null;
}

type StrokeLook = Pick<Stroke, "c" | "w" | "h" | "p">;

function styleStroke(ctx: CanvasRenderingContext2D, look: StrokeLook) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (look.h) {
    ctx.strokeStyle = look.c ?? HIGHLIGHT_COLORS[0];
    ctx.lineWidth = look.w ?? HIGHLIGHT_WIDTH;
    ctx.globalAlpha = HIGHLIGHT_ALPHA;
  } else {
    ctx.strokeStyle = look.c ?? DEFAULT_INK;
    ctx.lineWidth = look.w ?? DEFAULT_WIDTH;
    ctx.globalAlpha = 1;
  }
}

// One stroke in its own look. `widthScale` multiplies the line width, for
// renders that are not at 1 CSS pixel per unit.
function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, scaleX: number, scaleY: number, widthScale = 1) {
  styleStroke(ctx, stroke);
  if (widthScale !== 1) ctx.lineWidth *= widthScale;
  drawSmoothPath(ctx, stroke.points, scaleX, scaleY, stroke.p === 1);
  ctx.globalAlpha = 1;
}

// Highlighter strokes go first so ink always stays on top of them.
function drawAllStrokes(ctx: CanvasRenderingContext2D, list: Stroke[], scale: number, widthScale = 1) {
  for (const stroke of list) if (stroke.h) drawStroke(ctx, stroke, scale, scale, widthScale);
  for (const stroke of list) if (!stroke.h) drawStroke(ctx, stroke, scale, scale, widthScale);
}

// Line widths follow the page: a stroke keeps its proportions at every zoom
// and pad width instead of thinning or fattening against its own shape.
function widthScaleFor(scale: number): number {
  return scale / INK_SCALE;
}

// A region of a canvas in page CSS px.
type DirtyBox = { x0: number; y0: number; x1: number; y1: number };

function growBox(box: DirtyBox | null, x0: number, y0: number, x1: number, y1: number): DirtyBox {
  return box
    ? { x0: Math.min(box.x0, x0), y0: Math.min(box.y0, y0), x1: Math.max(box.x1, x1), y1: Math.max(box.y1, y1) }
    : { x0, y0, x1, y1 };
}

// Clears only what was drawn last frame. Clearing a whole page-sized canvas
// every frame is millions of pixels when zoomed in, and it is what made the
// live stroke and the eraser circle lag. 2px margin for antialiasing.
function clearBox(canvas: HTMLCanvasElement | null, box: DirtyBox | null) {
  const ctx = ctxOf(canvas);
  if (!ctx || !box) return;
  ctx.clearRect(box.x0 - 2, box.y0 - 2, box.x1 - box.x0 + 4, box.y1 - box.y0 + 4);
}

// The canvases draw in page CSS px through a transform that may also shift
// them to a canvas window, so clearing goes through the identity transform.
function clearCanvas(canvas: HTMLCanvasElement | null) {
  const ctx = ctxOf(canvas);
  if (!canvas || !ctx) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

// What is left of a stroke after an eraser of this radius passes over (x, y).
// null means the stroke was not touched. Segments are split into short pieces
// first: simplified strokes have long straight runs with no point near the
// eraser, which would otherwise slip through it.
function eraseFromStroke(stroke: Stroke, x: number, y: number, r: number): Stroke[] | null {
  if (!strokeHit(stroke.points, x, y, r)) return null;
  const pts = stroke.points;
  const n = pts.length / 2;
  const dense: number[] = [pts[0], pts[1]];
  for (let i = 1; i < n; i++) {
    const x0 = pts[(i - 1) * 2];
    const y0 = pts[(i - 1) * 2 + 1];
    const x1 = pts[i * 2];
    const y1 = pts[i * 2 + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (r / 2)));
    for (let k = 1; k <= steps; k++) dense.push(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps);
  }
  const out: Stroke[] = [];
  let run: number[] = [];
  // A leftover shorter than the eraser's radius is a crumb the eraser just
  // missed, not ink the student meant to keep.
  const runLength = () => {
    let len = 0;
    for (let i = 2; i < run.length; i += 2) len += Math.hypot(run[i] - run[i - 2], run[i + 1] - run[i - 1]);
    return len;
  };
  const flush = () => {
    if (run.length >= 4 && runLength() >= r) out.push({ ...stroke, points: roundPoints(simplifyStroke(run, SIMPLIFY_EPSILON)) });
    run = [];
  };
  for (let i = 0; i < dense.length; i += 2) {
    if (Math.hypot(dense[i] - x, dense[i + 1] - y) <= r) flush();
    else run.push(dense[i], dense[i + 1]);
  }
  flush();
  return out;
}

function round1(value: number): number {
  return Math.round(value * COORD_PRECISION) / COORD_PRECISION;
}

function roundPoints(points: number[]): number[] {
  return points.map(round1);
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// Tested against the stroke's segments rather than only its stored points:
// RDP simplification leaves long straight runs with very sparse points, and a
// point-only test would refuse to erase the middle of them.
function strokeHit(points: number[], x: number, y: number, radius: number): boolean {
  if (points.length < 4) {
    return points.length >= 2 && Math.hypot(points[0] - x, points[1] - y) <= radius;
  }
  for (let i = 0; i + 3 < points.length; i += 2) {
    if (distanceToSegment(x, y, points[i], points[i + 1], points[i + 2], points[i + 3]) <= radius) return true;
  }
  return false;
}

// Half of a stroke's drawn width, in logical units: the reach of its edge.
function strokeHalfWidth(stroke: Stroke): number {
  return (stroke.w ?? (stroke.h ? HIGHLIGHT_WIDTH : DEFAULT_WIDTH)) / INK_SCALE / 2;
}

// What a lasso or box would pick up right now (lib/padSelect has the rules).
// `wrap` is Ctrl, Cmd or Alt held: only strokes almost entirely inside.
function strokesInShape(strokes: Stroke[], mode: SelectMode, points: number[], scale: number, wrap: boolean): Stroke[] {
  return selectInShape(strokes, { mode, points }, { scale, wrap, halfWidth: strokeHalfWidth });
}

// Transforms keep the stroke's look (color, width, highlighter flag): dropping
// it is what turned moved or resized highlights and colored ink black.
function translateStroke(stroke: Stroke, dx: number, dy: number): Stroke {
  return { ...stroke, points: stroke.points.map((v, i) => round1(v + (i % 2 === 0 ? dx : dy))) };
}

function scaleStroke(stroke: Stroke, ax: number, ay: number, factor: number): Stroke {
  return { ...stroke, points: stroke.points.map((v, i) => round1(i % 2 === 0 ? ax + (v - ax) * factor : ay + (v - ay) * factor)) };
}

function rotateStroke(stroke: Stroke, cx: number, cy: number, angle: number): Stroke {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const points: number[] = [];
  for (let i = 0; i < stroke.points.length; i += 2) {
    const dx = stroke.points[i] - cx;
    const dy = stroke.points[i + 1] - cy;
    points.push(round1(cx + dx * cos - dy * sin), round1(cy + dx * sin + dy * cos));
  }
  return { ...stroke, points };
}

// Holding the pen still this long at the end of a stroke snaps it to a shape.
const SHAPE_HOLD_MS = 500;
// Pen movement under this (CSS px) still counts as holding still.
const SHAPE_HOLD_SLOP_PX = 4;
const PEN_SHAPES: ShapeKind[] = ["line", "ellipse", "rect", "triangle", "star"];
// The highlighter only straightens, for underlining.
const HIGHLIGHT_SHAPES: ShapeKind[] = ["line"];

// Distance above the selection box of its rotate handle, in CSS pixels.
const ROTATE_HANDLE_GAP_PX = 26;
// A rotation within this of a right angle (or level) snaps to it.
const ROTATE_SNAP_RAD = (4 * Math.PI) / 180;

// Where a selection's rotate handle sits, in logical units: above the box.
// The sheet has no top edge any more, so it never has to move below.
function rotateHandleAt(b: { minX: number; minY: number; maxX: number; maxY: number }, scale: number): [number, number] {
  const pad = SELECT_PAD_PX / scale;
  const gap = ROTATE_HANDLE_GAP_PX / scale;
  return [(b.minX + b.maxX) / 2, b.minY - pad - gap];
}

type TransformGesture =
  | { kind: "move"; base: Stroke[]; dx: number; dy: number }
  | { kind: "scale"; base: Stroke[]; ax: number; ay: number; factor: number }
  | { kind: "rotate"; base: Stroke[]; cx: number; cy: number; angle: number };

function transformSelection(g: TransformGesture): Stroke[] {
  if (g.kind === "move") return g.base.map((s) => translateStroke(s, g.dx, g.dy));
  if (g.kind === "scale") return g.base.map((s) => scaleStroke(s, g.ax, g.ay, g.factor));
  return g.base.map((s) => rotateStroke(s, g.cx, g.cy, g.angle));
}

// Draws a polyline as a spline that passes THROUGH every sample. The old
// midpoint-quadratic curve only touched the midpoints, so it cut inside every
// sample: on dense live input that was invisible, but on the sparser
// simplified stroke it bent straight lines and reshaped the stroke on lift,
// and zooming in magnified the bends into waves. Tangents are weighted by the
// neighbouring segment lengths (chordal Catmull-Rom), which keeps uneven
// spacing from overshooting. Straight hops between raw samples are what made
// handwriting look faceted, so a plain polyline is not an option either.
function drawSmoothPath(ctx: CanvasRenderingContext2D, points: number[], scaleX: number, scaleY: number, straight = false) {
  const n = points.length / 2;
  if (n < 2) return;
  const px = (i: number) => points[Math.max(0, Math.min(n - 1, i)) * 2] * scaleX;
  const py = (i: number) => points[Math.max(0, Math.min(n - 1, i)) * 2 + 1] * scaleY;
  const len = (i: number, j: number) => Math.hypot(px(j) - px(i), py(j) - py(i));
  ctx.beginPath();
  ctx.moveTo(px(0), py(0));
  if (n === 2 || straight) {
    for (let i = 1; i < n; i++) ctx.lineTo(px(i), py(i));
  } else {
    for (let i = 0; i < n - 1; i++) {
      const d12 = len(i, i + 1);
      if (d12 === 0) continue;
      const d01 = i > 0 ? len(i - 1, i) : 0;
      const d23 = i + 2 < n ? len(i + 1, i + 2) : 0;
      const k1 = d12 / 3 / (d01 + d12);
      const k2 = d12 / 3 / (d12 + d23);
      ctx.bezierCurveTo(
        px(i) + (px(i + 1) - px(i - 1)) * k1,
        py(i) + (py(i + 1) - py(i - 1)) * k1,
        px(i + 1) - (px(i + 2) - px(i)) * k2,
        py(i + 1) - (py(i + 2) - py(i)) * k2,
        px(i + 1),
        py(i + 1),
      );
    }
  }
  ctx.stroke();
}

// One pointer gesture. Erasing is modelled as a gesture rather than a mode
// flag so a stylus eraser tip can erase without disturbing whichever tool the
// toolbar has selected. Gestures are tracked per pointer id, because a stylus
// drawing and a palm or finger resting on the glass are two live pointers at
// once and must not interfere with each other.
type Gesture =
  | {
      kind: "draw";
      pointerId: number;
      // Smoothed samples, logical units. What gets saved.
      points: number[];
      // The pen's raw latest position, drawn past the smoothed points so the
      // line always reaches the pen, and kept as the stroke's end on lift.
      tip: [number, number] | null;
      // The browser's guess at the next position, drawn for one frame only.
      predict: [number, number] | null;
      filter: InkFilter;
      // A tap leaves a dot (pen and mouse; a finger tap may be a palm).
      dots: boolean;
      look: StrokeLook;
      // Where the pen last settled (client px) and the timer that snaps the
      // stroke to a shape if it stays there.
      hold?: { x: number; y: number; timer: number };
      // Set once snapped: the shape as recognised, the point it turns and
      // scales around, and where the pen was when it snapped. Moving the pen
      // after that resizes and rotates the shape until the pen lifts.
      shape?: { kind: ShapeKind; base: number[]; cx: number; cy: number; ax: number; ay: number };
    }
  | { kind: "shape"; pointerId: number; id: ShapeId; from: [number, number]; to: [number, number]; look: StrokeLook }
  | { kind: "erase"; pointerId: number; snapshot: Stroke[]; remaining: Stroke[]; last?: [number, number] }
  | { kind: "pan"; pointerId: number; startX: number; startY: number; camX: number; camY: number }
  | {
      kind: "select";
      pointerId: number;
      mode: SelectMode;
      points: number[];
      // Shift: what this drag picks is added to the selection (a tap toggles).
      add: boolean;
      // Ctrl, Cmd or Alt: pick only what is almost entirely inside.
      wrap: boolean;
      // A finger taps with a wider reach than a pen.
      coarse: boolean;
      // What the shape would pick if the pen lifted now, drawn as it moves.
      preview: Stroke[];
    }
  | { kind: "move"; pointerId: number; startX: number; startY: number; base: Stroke[]; rest: Stroke[]; dx: number; dy: number }
  | { kind: "scale"; pointerId: number; ax: number; ay: number; startDist: number; base: Stroke[]; rest: Stroke[]; factor: number }
  | { kind: "rotate"; pointerId: number; cx: number; cy: number; startAngle: number; base: Stroke[]; rest: Stroke[]; angle: number };

// Ink copied in a scratch pad, shared by every pad in the session so a part's
// work can be pasted into the next part. Never saved or sent anywhere.
let inkClipboard: { strokes: Stroke[]; source: object | null; version: number } = {
  strokes: [],
  source: null,
  version: 0,
};

function CanvasSurface({ strokes, onStrokesChange, paperStyle, onEdgeDrag, onLookChange }: CanvasSurfaceProps) {
  // Three stacked canvases. The static one holds committed strokes and gains
  // each new stroke incrementally; the live one holds just the stroke being
  // drawn; the overlay holds selection chrome and the preview of a selection
  // being moved or resized. Repainting every committed stroke after every
  // stroke is what made writing stall once a page had real work on it.
  const staticCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // The ruling, under the ink, painted from the camera like the ink is.
  const paperCanvasRef = useRef<HTMLCanvasElement>(null);
  // Carries the canvases. A pan slides it and a zoom in progress scales it,
  // both as a transform, so neither repaints anything.
  const sheetRef = useRef<HTMLDivElement>(null);
  const gesturesRef = useRef<Map<number, Gesture>>(new Map());
  const rafPendingRef = useRef(false);
  // The canvases' scale (CSS px per logical unit) and window, the view size
  // and the 100% scale, set when the canvases are placed.
  const dimsRef = useRef<{ scale: number; base: number; viewW: number; viewH: number; win: CanvasWindow }>({
    scale: INK_SCALE,
    base: INK_SCALE,
    viewW: 0,
    viewH: 0,
    win: { ox: 0, oy: 0, w: 1, h: 1, density: 1 },
  });
  // The camera as shown: the logical point at the view's top-left and its
  // scale. Everything that maps a pointer to the sheet reads this, so a pan or
  // a resize never re-renders React. Mid-zoom its scale runs ahead of the
  // canvases' until they are rebuilt.
  const camRef = useRef<Camera>({ x: 0, y: 0, scale: INK_SCALE });
  // Set the first time the view has a size, when the pad opens on the ink.
  const cameraReadyRef = useRef(false);
  // How long the last canvas rebuild took, to decide how eagerly to rebuild.
  const rebuildMsRef = useRef(0);
  // What the static canvas currently shows, so a single added stroke is drawn
  // alone instead of repainting the page.
  const paintedRef = useRef<{ strokes: Stroke[]; key: string } | null>(null);

  const [allowFingerDraw, setAllowFingerDraw] = useState<boolean>(() => {
    const saved = localStorage.getItem(scopeKey("nosey_scratchpad_finger"));
    return saved === null ? true : saved === "1";
  });
  const [tool, setTool] = useState<Tool>("pen");
  const [shapeId, setShapeId] = useState<ShapeId>("rect");
  const shapeIdRef = useRef<ShapeId>("rect");
  shapeIdRef.current = shapeId;
  const [labelText, setLabelText] = useState("");
  const labelTextRef = useRef("");
  labelTextRef.current = labelText;
  const [prefs, setPrefs] = useState<PenPrefs>(loadPenPrefs);
  // Question annotations use the highlighter when it is picked, else the pen.
  useEffect(() => {
    onLookChange?.(
      tool === "highlight" ? { h: 1, c: prefs.hlColor, w: prefs.hlWidth } : { c: prefs.color, w: prefs.width },
    );
  }, [tool, prefs.color, prefs.width, prefs.hlColor, prefs.hlWidth, onLookChange]);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    try {
      localStorage.setItem(scopeKey("nosey_scratchpad_pen"), JSON.stringify(prefs));
    } catch {
      /* storage blocked: the choice just does not persist */
    }
  }, [prefs]);
  // Where the eraser is, in logical units, for its on-canvas size circle.
  const hoverRef = useRef<[number, number] | null>(null);
  const toolRef = useRef<Tool>("pen");
  // A stylus hovering with its eraser end, whatever tool is picked.
  const stylusEraserHoverRef = useRef(false);
  toolRef.current = tool;
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  // Space held: a mouse drag moves the view instead of drawing. pointerOver:
  // the mouse is over the drawing area, where space always means pan, even
  // with a toolbar button still focused from the last click.
  const spaceHeldRef = useRef(false);
  const pointerOverRef = useRef(false);
  const touchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const penDownRef = useRef<Set<number>>(new Set());
  const lastSizeKeyRef = useRef("");
  // Wide pads get the rail down the right edge; small ones and phones a dock along the bottom.
  const stageRef = useRef<HTMLDivElement>(null);
  const [railLayout, setRailLayout] = useState<"side" | "bottom">("side");
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const { width, height } = stage.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      setRailLayout(width <= 640 || height < 510 ? "bottom" : "side");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const [selectMode, setSelectMode] = useState<SelectMode>("lasso");
  const [selected, setSelected] = useState<Stroke[]>([]);
  const selectedRef = useRef<Stroke[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<Stroke[][]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[][]>([]);

  // The canvas owns what it renders. Routing every stroke through the parent
  // first meant a finished stroke could not appear until the whole test page
  // re-rendered, which is why ink showed up seconds late.
  const [localStrokes, setLocalStrokes] = useState<Stroke[]>(strokes);
  const localStrokesRef = useRef<Stroke[]>(strokes);
  // Arrays this component has handed to the parent. A prop that matches one is
  // an echo of our own edit, not news from outside: adopting a slightly older
  // echo would wipe the newest stroke.
  const emittedRef = useRef<Stroke[][]>([strokes]);
  const onChangeRef = useRef(onStrokesChange);
  const pendingRef = useRef<Stroke[] | null>(null);
  const notifyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onChangeRef.current = onStrokesChange;
  }, [onStrokesChange]);

  // Adopt strokes that came from outside (a draft loading, the parent
  // resetting) while ignoring the echo of what this component just emitted.
  useEffect(() => {
    if (emittedRef.current.includes(strokes)) return;
    emittedRef.current = [strokes];
    localStrokesRef.current = strokes;
    setLocalStrokes(strokes);
    selectedRef.current = [];
    setSelected([]);
    // A draft that loads after the pad opened: show it, like a fresh open.
    if (cameraReadyRef.current) {
      openCamera();
      rebuild();
    }
    // openCamera and rebuild read only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes]);

  const flushNotify = useCallback(() => {
    if (notifyTimerRef.current != null) {
      window.clearTimeout(notifyTimerRef.current);
      notifyTimerRef.current = null;
    }
    const pending = pendingRef.current;
    if (pending) {
      pendingRef.current = null;
      onChangeRef.current(pending);
    }
  }, []);

  const commitStrokes = useCallback(
    (next: Stroke[]) => {
      localStrokesRef.current = next;
      emittedRef.current = [...emittedRef.current.slice(-7), next];
      setLocalStrokes(next);
      // Tell the parent once the pen has been still for a moment. The parent
      // update re-renders the test page and schedules a draft save; doing that
      // per stroke is what froze the pad between strokes.
      pendingRef.current = next;
      if (notifyTimerRef.current != null) window.clearTimeout(notifyTimerRef.current);
      notifyTimerRef.current = window.setTimeout(flushNotify, NOTIFY_DELAY_MS);
    },
    [flushNotify],
  );

  useEffect(() => {
    const flushIfHidden = () => {
      if (document.visibilityState === "hidden") flushNotify();
    };
    openPadFlushers.add(flushNotify);
    window.addEventListener("pagehide", flushNotify);
    document.addEventListener("visibilitychange", flushIfHidden);
    return () => {
      openPadFlushers.delete(flushNotify);
      window.removeEventListener("pagehide", flushNotify);
      document.removeEventListener("visibilitychange", flushIfHidden);
      flushNotify();
    };
  }, [flushNotify]);

  const pushHistory = useCallback((snapshot: Stroke[]) => {
    setHistory((h) => [...h, snapshot].slice(-HISTORY_LIMIT));
    setRedoStack([]);
  }, []);

  // Circle-to-calculate (spec-pad-calculator.md): what Kojo read from the
  // selection and its value, shown in PadCalcBar until pasted or closed.
  const [calc, setCalc] = useState<{ busy: boolean; result: PadCalcResult | null } | null>(null);
  const calcRunRef = useRef(0);

  // The pad's own right-click menu: where it was opened, in client px and as
  // a point on the sheet.
  const [menu, setMenu] = useState<{ x: number; y: number; at: [number, number]; ink?: { top: number; bottom: number } } | null>(null);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menu !== null;
  // A press that does nothing to the page if it is let go where it landed: it
  // opens the menu, or it only put the menu away. One that moves is a gesture.
  const pressRef = useRef<{ id: number; x: number; y: number; opens: boolean } | null>(null);
  const menuDismissedAtRef = useRef<number | null>(null);
  // Set while the menu pastes, so what arrives lands where it was opened.
  const pasteAtRef = useRef<[number, number] | null>(null);

  const setSelection = useCallback((next: Stroke[]) => {
    selectedRef.current = next;
    setSelected(next);
    if (next.length === 0) {
      setMenu(null);
      calcRunRef.current += 1;
      setCalc(null);
    }
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Where the sheet is shown: page px (logical * shown scale) at the view's
  // top-left. Whole pixels at rest, so the canvases are never resampled;
  // exact while a zoom preview is scaling them anyway.
  function shownOffset(): { ox: number; oy: number; s: number } {
    const cam = camRef.current;
    const ox = cam.x * cam.scale;
    const oy = cam.y * cam.scale;
    return cam.scale === dimsRef.current.scale
      ? { ox: Math.round(ox), oy: Math.round(oy), s: cam.scale }
      : { ox, oy, s: cam.scale };
  }

  // A view point (CSS px inside the pad's border) as a logical point.
  function viewToWorld(vx: number, vy: number): [number, number] {
    const { ox, oy, s } = shownOffset();
    return [(vx + ox) / s, (vy + oy) / s];
  }

  // Client px to logical units through the camera as shown, so a pen that
  // lands mid-zoom still marks where it touched. One rect read per event.
  function worldMapper(): (clientX: number, clientY: number) => [number, number] {
    const container = containerRef.current;
    if (!container) return () => [0, 0];
    const rect = container.getBoundingClientRect();
    const left = rect.left + container.clientLeft;
    const top = rect.top + container.clientTop;
    const { ox, oy, s } = shownOffset();
    return (clientX, clientY) => [(clientX - left + ox) / s, (clientY - top + oy) / s];
  }

  const toLogical = useCallback((clientX: number, clientY: number): [number, number] => worldMapper()(clientX, clientY), []);

  // Paints committed strokes. With no override and exactly one new stroke
  // since the last paint, only that stroke is drawn. `override` lets an erase
  // or move drag preview its result before it is committed.
  const paintStatic = useCallback((override?: Stroke[]) => {
    const canvas = staticCanvasRef.current;
    const ctx = ctxOf(canvas);
    if (!canvas || !ctx) return;
    const { scale, win } = dimsRef.current;
    const list = override ?? localStrokesRef.current;
    const key = `${scale}x${win.ox}x${win.oy}x${canvas.width}x${canvas.height}`;
    const prev = paintedRef.current;
    if (
      !override &&
      prev &&
      prev.key === key &&
      list.length === prev.strokes.length + 1 &&
      !list[list.length - 1].h &&
      prev.strokes.every((stroke, i) => stroke === list[i])
    ) {
      drawStroke(ctx, list[list.length - 1], scale, scale, widthScaleFor(scale));
    } else {
      // A new highlight repaints everything: it has to go under the ink.
      clearCanvas(canvas);
      // Only what the window shows, padded by the widest stroke. Far zoomed
      // out, marks too small to see are skipped as well.
      const pad = HIGHLIGHT_WIDTH_RANGE[1] / INK_SCALE + 4 / scale;
      const rect = {
        minX: win.ox / scale - pad,
        minY: win.oy / scale - pad,
        maxX: (win.ox + win.w) / scale + pad,
        maxY: (win.oy + win.h) / scale + pad,
      };
      const lod = scale / dimsRef.current.base < LOD_ZOOM ? LOD_MIN_PX : 0;
      drawAllStrokes(ctx, visibleStrokes(list, rect, scale, lod), scale, widthScaleFor(scale));
    }
    paintedRef.current = override ? null : { strokes: list, key };
  }, []);

  // What the live and overlay layers drew last frame (page CSS px).
  const liveDirtyRef = useRef<DirtyBox | null>(null);
  const overlayDirtyRef = useRef<DirtyBox | null>(null);

  function clearLive() {
    clearCanvas(liveCanvasRef.current);
    liveDirtyRef.current = null;
  }

  // Redraws the in-progress strokes whole, once per frame. One stroke is at
  // most a couple of thousand points, so this is cheap, and it lets the line
  // run all the way to the pen tip instead of stopping at the last smoothed
  // sample behind it. The predicted position is a separate straight tail, so
  // a wrong guess never bends the curve through the real samples.
  function renderLive() {
    const canvas = liveCanvasRef.current;
    const ctx = ctxOf(canvas);
    if (!canvas || !ctx) return;
    clearBox(canvas, liveDirtyRef.current);
    const { scale } = dimsRef.current;
    let dirty: DirtyBox | null = null;
    for (const gesture of gesturesRef.current.values()) {
      if (gesture.kind === "shape") {
        const placed = shapeStrokes(gesture.id, gesture.from, gesture.to, gesture.look);
        for (const s of placed) {
          styleStroke(ctx, s);
          ctx.lineWidth *= widthScaleFor(scale);
          drawSmoothPath(ctx, s.points, scale, scale, true);
          ctx.globalAlpha = 1;
        }
        const sb = strokeBounds(placed);
        if (sb) {
          const pad = 40 * widthScaleFor(scale) + 4;
          dirty = growBox(dirty, sb.minX * scale - pad, sb.minY * scale - pad, sb.maxX * scale + pad, sb.maxY * scale + pad);
        }
        continue;
      }
      if (gesture.kind !== "draw") continue;
      styleStroke(ctx, gesture.look);
      ctx.lineWidth *= widthScaleFor(scale);
      let pts = gesture.tip ? gesture.points.concat(gesture.tip) : gesture.points;
      // The pen just touched down: show the dot it will leave right away.
      if (pts.length === 2 && gesture.dots) pts = [pts[0], pts[1], pts[0] + DOT_LENGTH, pts[1]];
      drawSmoothPath(ctx, pts, scale, scale, gesture.look.p === 1);
      if (gesture.predict && pts.length >= 4) {
        ctx.beginPath();
        ctx.moveTo(pts[pts.length - 2] * scale, pts[pts.length - 1] * scale);
        ctx.lineTo(gesture.predict[0] * scale, gesture.predict[1] * scale);
        ctx.stroke();
        pts = pts.concat(gesture.predict);
      }
      ctx.globalAlpha = 1;
      // The spline can bow out past its points by a little; the line width
      // pad covers it.
      const b = strokeBounds([{ points: pts }]);
      const pad = ctx.lineWidth + 4;
      if (b) dirty = growBox(dirty, b.minX * scale - pad, b.minY * scale - pad, b.maxX * scale + pad, b.maxY * scale + pad);
    }
    liveDirtyRef.current = dirty;
  }

  // The strokes a select drag would pick if it ended here. A drag too short to
  // be a lasso (a tap in progress) previews nothing.
  function pickPreview(gesture: Extract<Gesture, { kind: "select" }>): Stroke[] {
    const { scale } = dimsRef.current;
    const p = gesture.points;
    let extent = 0;
    for (let i = 2; i < p.length; i += 2) extent = Math.max(extent, Math.hypot(p[i] - p[0], p[i + 1] - p[1]));
    if (extent * scale < 6) return [];
    return strokesInShape(localStrokesRef.current, gesture.mode, p, scale, gesture.wrap);
  }

  function drawOverlay() {
    const canvas = overlayCanvasRef.current;
    const ctx = ctxOf(canvas);
    if (!canvas || !ctx) return;
    clearBox(canvas, overlayDirtyRef.current);
    let dirty: DirtyBox | null = null;
    const { scale } = dimsRef.current;
    let active: Extract<Gesture, { kind: "move" | "scale" | "rotate" | "select" }> | undefined;
    for (const gesture of gesturesRef.current.values()) {
      if (gesture.kind === "move" || gesture.kind === "scale" || gesture.kind === "rotate" || gesture.kind === "select") active = gesture;
    }
    let shown = selectedRef.current;
    const transforming = !!active && active.kind !== "select";
    if (active && active.kind !== "select") shown = transformSelection(active);

    if (shown.length) {
      // While dragging, the selection is drawn here in its own look (the
      // static layer has it lifted out). At rest it stays on the static layer
      // untouched: no blue recolor, only the box and handles mark it.
      if (transforming) drawAllStrokes(ctx, shown, scale, widthScaleFor(scale));
      ctx.strokeStyle = SELECT_COLOR;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash([]);
      const b = strokeBounds(shown);
      if (b) {
        const pad = SELECT_PAD_PX / scale;
        const x = (b.minX - pad) * scale;
        const y = (b.minY - pad) * scale;
        const w = (b.maxX - b.minX + pad * 2) * scale;
        const h = (b.maxY - b.minY + pad * 2) * scale;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(x, y, w, h);
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        for (const [cx, cy] of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) {
          ctx.beginPath();
          ctx.rect(cx - HANDLE_PX, cy - HANDLE_PX, HANDLE_PX * 2, HANDLE_PX * 2);
          ctx.fill();
          ctx.stroke();
        }
        if (active?.kind !== "rotate") {
          const [hx, hy] = rotateHandleAt(b, scale);
          const rx = hx * scale;
          const ry = hy * scale;
          const below = ry > y + h;
          ctx.beginPath();
          ctx.moveTo(rx, below ? y + h : y);
          ctx.lineTo(rx, below ? ry - HANDLE_PX - 1 : ry + HANDLE_PX + 1);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(rx, ry, HANDLE_PX + 1, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          dirty = growBox(dirty, rx - HANDLE_PX - 3, ry - HANDLE_PX - 3, rx + HANDLE_PX + 3, ry + HANDLE_PX + 3);
        }
        // The box with its handles, and the widest stroke a transform draws.
        const reach = HANDLE_PX + 3 + (transforming ? HIGHLIGHT_WIDTH * widthScaleFor(scale) : 0);
        dirty = growBox(dirty, x - reach, y - reach, x + w + reach, y + h + reach);
      }
    }
    // The eraser's size, drawn where it will act.
    const hover = hoverRef.current;
    let erasing = toolRef.current === "erase" || stylusEraserHoverRef.current;
    for (const gesture of gesturesRef.current.values()) if (gesture.kind === "erase") erasing = true;
    if (hover && erasing) {
      const radius = prefsRef.current.eraserPx / 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(hover[0] * scale, hover[1] * scale, radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.fill();
      ctx.strokeStyle = "#6b7a5c";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      dirty = growBox(dirty, hover[0] * scale - radius - 2, hover[1] * scale - radius - 2, hover[0] * scale + radius + 2, hover[1] * scale + radius + 2);
    }
    if (active?.kind === "select" && active.points.length >= 4) {
      const p = active.points;
      // What would be picked: a soft halo behind each stroke, so the person
      // sees the catch before lifting the pen (Excalidraw and GoodNotes do the same).
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(113, 131, 85, 0.45)";
      const widen = widthScaleFor(scale);
      for (const stroke of active.preview) {
        const sp = stroke.points;
        if (sp.length < 2) continue;
        ctx.lineWidth = Math.max(8, ((stroke.w ?? (stroke.h ? HIGHLIGHT_WIDTH : DEFAULT_WIDTH)) / INK_SCALE) * widen * scale * 0.8 + 6);
        ctx.beginPath();
        ctx.moveTo(sp[0] * scale, sp[1] * scale);
        if (sp.length === 2) ctx.lineTo(sp[0] * scale + 0.1, sp[1] * scale);
        for (let i = 2; i < sp.length; i += 2) ctx.lineTo(sp[i] * scale, sp[i + 1] * scale);
        ctx.stroke();
        const sb = strokeBounds([stroke]);
        if (sb) {
          const reach = ctx.lineWidth + 2;
          dirty = growBox(dirty, sb.minX * scale - reach, sb.minY * scale - reach, sb.maxX * scale + reach, sb.maxY * scale + reach);
        }
      }
      // The region itself: a faint wash, a dashed edge, and the line that will
      // close the loop when the pen lifts.
      ctx.strokeStyle = SELECT_COLOR;
      ctx.fillStyle = "rgba(113, 131, 85, 0.08)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      if (active.mode === "box") {
        const x0 = p[0] * scale;
        const y0 = p[1] * scale;
        ctx.rect(x0, y0, p[p.length - 2] * scale - x0, p[p.length - 1] * scale - y0);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.moveTo(p[0] * scale, p[1] * scale);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * scale, p[i + 1] * scale);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p[0] * scale, p[1] * scale);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * scale, p[i + 1] * scale);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(p[p.length - 2] * scale, p[p.length - 1] * scale);
        ctx.lineTo(p[0] * scale, p[1] * scale);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);
      const tb = strokeBounds([{ points: p }]);
      if (tb) dirty = growBox(dirty, tb.minX * scale - 2, tb.minY * scale - 2, tb.maxX * scale + 2, tb.maxY * scale + 2);
    }
    overlayDirtyRef.current = dirty;
  }

  // Pointer events fire faster than the display refreshes, so the live and
  // overlay layers are redrawn once per frame rather than once per event.
  function scheduleFrame() {
    if (rafPendingRef.current) return;
    rafPendingRef.current = true;
    requestAnimationFrame(() => {
      rafPendingRef.current = false;
      renderLive();
      drawOverlay();
    });
  }

  // Puts the canvases over `win` and repaints them. Any assignment to
  // canvas.width/height clears the canvas, so a backing store is only
  // reallocated when its size really changes; either way every layer is
  // repainted in the same task, so nothing blinks.
  const placeCanvases = useCallback(
    (win: CanvasWindow) => {
      const canvases = [paperCanvasRef.current, staticCanvasRef.current, overlayCanvasRef.current, liveCanvasRef.current];
      for (const canvas of canvases) {
        if (!canvas) continue;
        const bw = Math.max(1, Math.round(win.w * win.density));
        const bh = Math.max(1, Math.round(win.h * win.density));
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
        canvas.style.width = `${win.w}px`;
        canvas.style.height = `${win.h}px`;
        canvas.style.left = `${win.ox}px`;
        canvas.style.top = `${win.oy}px`;
        // Drawing code works in page CSS px; this maps them into the window.
        const ctx = ctxOf(canvas);
        if (ctx) ctx.setTransform(bw / win.w, 0, 0, bh / win.h, (-win.ox * bw) / win.w, (-win.oy * bh) / win.h);
      }
      dimsRef.current = { ...dimsRef.current, win };
      paintedRef.current = null;
      paintPaper();
      // The window may have moved without a reallocation: a dirty box in page
      // px no longer covers what is on these, so they are cleared whole.
      clearLive();
      clearCanvas(overlayCanvasRef.current);
      overlayDirtyRef.current = null;
      paintStatic();
      renderLive();
      drawOverlay();
    },
    // paintPaper, renderLive and drawOverlay read only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paintStatic],
  );

  // The ruling over the canvas window, from logical coordinates, so the lines
  // stay under the writing at any pan or zoom. Fades out zoomed far out.
  const paperStyleRef = useRef(paperStyle);
  paperStyleRef.current = paperStyle;
  function paintPaper() {
    const canvas = paperCanvasRef.current;
    const ctx = ctxOf(canvas);
    if (!canvas || !ctx) return;
    clearCanvas(canvas);
    const { scale, base, win } = dimsRef.current;
    const fade = Math.min(1, Math.max(0, (scale / base - PAPER_FADE_END) / (PAPER_FADE_START - PAPER_FADE_END)));
    canvas.style.opacity = String(fade);
    const style = paperStyleRef.current;
    if (style === "blank" || fade === 0) return;
    const step = (style === "lined" ? PAPER_LINE_STEP : PAPER_GRID_STEP) * scale;
    // On whole device pixels, so a 1px line is one crisp line, not two faint ones.
    const snap = (v: number) => Math.round(v * win.density) / win.density;
    ctx.fillStyle = PAPER_COLOR;
    // Lined paper rules the bottom of each line; graph paper starts each cell.
    const shift = style === "lined" ? -1 : 0;
    for (let k = Math.floor(win.oy / step); k * step <= win.oy + win.h + 1; k++) {
      ctx.fillRect(win.ox, snap(k * step) + shift, win.w, 1);
    }
    if (style === "graph") {
      for (let k = Math.floor(win.ox / step); k * step <= win.ox + win.w + 1; k++) {
        ctx.fillRect(snap(k * step), win.oy, 1, win.h);
      }
    }
  }

  useEffect(() => {
    paintPaper();
    // paintPaper reads only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperStyle]);

  // Shows the sheet where the camera is. At rest a plain translate; during a
  // zoom preview the painted canvases are scaled to the camera's scale too.
  function applyTransform() {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const { ox, oy, s } = shownOffset();
    const ratio = s / dimsRef.current.scale;
    sheet.style.transform = ratio === 1 ? `translate(${-ox}px, ${-oy}px)` : `translate(${-ox}px, ${-oy}px) scale(${ratio})`;
  }

  // Puts the canvases around the view at the camera's scale and repaints them.
  const rebuild = useCallback(() => {
    const started = performance.now();
    const cam = camRef.current;
    const { viewW, viewH } = dimsRef.current;
    dimsRef.current = { ...dimsRef.current, scale: cam.scale };
    applyTransform();
    placeCanvases(viewWindow(cam, viewW, viewH, window.devicePixelRatio || 1, MAX_CANVAS_PIXELS, CANVAS_WINDOW_MARGIN_PX));
    rebuildMsRef.current = performance.now() - started;
    // applyTransform reads only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeCanvases]);

  // True while the canvases still cover the view, with room to spare at rest.
  function viewCovered(): boolean {
    const { win, viewW, viewH, scale } = dimsRef.current;
    const cam = camRef.current;
    const k = scale / cam.scale;
    const slack = previewRef.current ? 0 : CANVAS_WINDOW_MARGIN_PX / 2;
    return !windowNeedsMove(win, viewW * k, viewH * k, cam.x * scale, cam.y * scale, slack);
  }

  // Moves the camera. The sheet only slides; the canvases are moved and
  // repainted when the view nears the edge of what they cover.
  function panTo(x: number, y: number) {
    camRef.current = { ...camRef.current, x, y };
    applyTransform();
    if (viewCovered()) return;
    if (previewRef.current) commitZoomPreview();
    else rebuild();
  }

  function panBy(dx: number, dy: number) {
    const cam = camRef.current;
    panTo(cam.x + dx / cam.scale, cam.y + dy / cam.scale);
  }

  // Where the pad opens. A page whose ink sits where the old fixed page had
  // it (from the top-left, within its width) opens at 100% from the top, as
  // it always did; anything else opens fitted to the ink, no closer than 100%.
  function openCamera() {
    const { viewW, viewH, base } = dimsRef.current;
    const b = strokeBounds(localStrokesRef.current);
    if (!b || (b.minX >= 0 && b.minY >= 0 && b.maxX * base <= viewW)) {
      zoomRef.current = 1;
      camRef.current = { x: 0, y: 0, scale: base };
    } else {
      const fit = fitCamera(b, viewW, viewH, base, { minZoom: MIN_ZOOM, maxZoom: 1, padPx: FIT_PAD_PX });
      zoomRef.current = fit.zoom;
      camRef.current = fit.cam;
    }
    setZoom(zoomRef.current);
  }

  // Sizes the canvases to the view. The first time, places the camera on the
  // ink; after that the point at the view's top-left stays put, and only a
  // narrow pad's scale follows its width.
  const applySize = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const viewW = container.clientWidth;
    const viewH = container.clientHeight;
    if (viewW <= 0 || viewH <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const base = baseScale(viewW, SCRATCH_PAD_LOGICAL_WIDTH, INK_SCALE);
    // A mode switch fires several resize callbacks in a row with nothing changed.
    const sizeKey = [viewW, viewH, base, dpr].join("x");
    if (sizeKey === lastSizeKeyRef.current) return;
    lastSizeKeyRef.current = sizeKey;
    if (settleTimerRef.current != null) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = null;
    previewRef.current = null;
    dimsRef.current = { ...dimsRef.current, viewW, viewH, base };
    if (!cameraReadyRef.current) {
      cameraReadyRef.current = true;
      openCamera();
    } else {
      camRef.current = { ...camRef.current, scale: base * zoomRef.current };
    }
    rebuild();
    // openCamera reads only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebuild]);

  const applySizeRef = useRef(applySize);
  useEffect(() => {
    applySizeRef.current = applySize;
  }, [applySize]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let timer: number | null = null;
    // Rebuilt in step with the resize, so the ink follows the pad's edge,
    // unless the last rebuild was slow (a very full view): then once the
    // resize stops.
    const observer = new ResizeObserver(() => {
      if (timer != null) window.clearTimeout(timer);
      timer = null;
      if (rebuildMsRef.current > HEAVY_REBUILD_MS) {
        timer = window.setTimeout(() => applySizeRef.current(), RESIZE_SETTLE_MS);
      } else {
        applySizeRef.current();
      }
    });
    observer.observe(container);
    applySizeRef.current();

    // Moving the window to another screen or zooming the browser changes the
    // pixel density without always resizing anything: rebuild at the new one.
    let densityQuery: MediaQueryList | null = null;
    const onDensity = () => {
      applySizeRef.current();
      watchDensity();
    };
    function watchDensity() {
      densityQuery?.removeEventListener("change", onDensity);
      densityQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      densityQuery.addEventListener("change", onDensity);
    }
    watchDensity();
    return () => {
      observer.disconnect();
      densityQuery?.removeEventListener("change", onDensity);
      if (timer != null) window.clearTimeout(timer);
    };
  }, []);

  // useLayoutEffect, not useEffect: a finished stroke is cleared from the live
  // layer synchronously, so the static layer has to pick it up before the
  // browser paints. On useEffect the stroke would blink out for one frame.
  useLayoutEffect(() => {
    paintStatic();
  }, [localStrokes, paintStatic]);

  useLayoutEffect(() => {
    drawOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, localStrokes]);

  function eraseAt(pointerId: number, clientX: number, clientY: number) {
    const gesture = gesturesRef.current.get(pointerId);
    if (!gesture || gesture.kind !== "erase") return;
    const [x, y] = toLogical(clientX, clientY);
    hoverRef.current = [x, y];
    const { scale } = dimsRef.current;
    // Sweep from the previous eraser position, so a fast drag erases a
    // continuous path instead of a row of dots.
    const from = gesture.last ?? [x, y];
    gesture.last = [x, y];
    const stepR = prefsRef.current.eraserPx / 4 / scale;
    const hops = Math.max(1, Math.ceil(Math.hypot(x - from[0], y - from[1]) / Math.max(0.01, stepR)));
    for (let k = 1; k <= hops; k++) {
      eraseAtPoint(gesture, from[0] + ((x - from[0]) * k) / hops, from[1] + ((y - from[1]) * k) / hops);
    }
    scheduleFrame();
  }

  function eraseAtPoint(gesture: Extract<Gesture, { kind: "erase" }>, x: number, y: number) {
    const { scale } = dimsRef.current;
    // The size control is a diameter in CSS pixels, so it feels the same at
    // any zoom; the radius here is in logical units.
    const r = prefsRef.current.eraserPx / 2 / scale;
    const mode = prefsRef.current.eraseMode;
    let changed = false;
    let next: Stroke[];
    if (mode === "precise") {
      next = [];
      for (const stroke of gesture.remaining) {
        // Widened by half the stroke's drawn width: the round caps of the
        // pieces left behind reach that far back into the gap, so an eraser
        // no wider than a highlighter used to cut a gap that closed itself.
        // Widths scale with the page, so in logical units this is constant.
        const half = (stroke.w ?? (stroke.h ? HIGHLIGHT_WIDTH : DEFAULT_WIDTH)) / INK_SCALE / 2;
        const pieces = eraseFromStroke(stroke, x, y, r + half);
        if (pieces === null) next.push(stroke);
        else {
          changed = true;
          next.push(...pieces);
        }
      }
    } else {
      next = gesture.remaining.filter((stroke) => {
        const hit = (mode !== "highlight" || stroke.h) && strokeHit(stroke.points, x, y, r);
        if (hit) changed = true;
        return !hit;
      });
    }
    if (changed) {
      gesture.remaining = next;
      paintStatic(next);
    }
  }

  // ── Selection actions ───────────────────────────────────────────────────

  function deleteSelection() {
    const sel = selectedRef.current;
    if (sel.length === 0) return;
    const prev = localStrokesRef.current;
    pushHistory(prev);
    commitStrokes(prev.filter((s) => !sel.includes(s)));
    setSelection([]);
  }

  // Ink copied in any pad lives in the shared inkClipboard, so it can be
  // pasted into another part's (or question's) pad. Pasting prefers a picture
  // on the system clipboard (see the paste handler) and falls back to this.
  const padIdRef = useRef({});
  const pasteCountRef = useRef(0);
  const pasteVersionRef = useRef(-1);

  function copySelection(): boolean {
    const sel = selectedRef.current;
    if (sel.length === 0) return false;
    inkClipboard = { strokes: sel, source: padIdRef.current, version: inkClipboard.version + 1 };
    // Replace any picture on the system clipboard, or the next Ctrl+V would
    // bring that back instead of this ink.
    void navigator.clipboard?.writeText(INK_CLIPBOARD_MARKER).catch(() => undefined);
    setNotice("Copied. Ctrl+V pastes it here or in another part's pad.");
    return true;
  }

  function cutSelection() {
    if (copySelection()) deleteSelection();
  }

  function pasteInk(): boolean {
    const { strokes: source, source: fromPad, version } = inkClipboard;
    if (source.length === 0) return false;
    if (pasteVersionRef.current !== version) {
      // A new copy: pasted into the pad it came from it lands a step along
      // (not on top of the original); into another pad, where it was.
      pasteVersionRef.current = version;
      pasteCountRef.current = fromPad === padIdRef.current ? 0 : -1;
    }
    const prev = localStrokesRef.current;
    if (prev.length + source.length > MAX_STROKES_PER_QUESTION) {
      setNotice("The page is full. Erase something before pasting.");
      return true;
    }
    const at = pasteAtRef.current;
    const from = at && strokeBounds(source);
    let dx: number;
    let dy: number;
    if (at && from) {
      dx = at[0] - from.minX;
      dy = at[1] - from.minY;
    } else {
      // Each further paste lands a little further along, so pastes do not stack.
      pasteCountRef.current += 1;
      dx = dy = DUPLICATE_OFFSET * pasteCountRef.current;
    }
    const copies = source.map((st) => translateStroke(st, dx, dy));
    pushHistory(prev);
    commitStrokes([...prev, ...copies]);
    setTool("select");
    setSelection(copies);
    return true;
  }

  // The selection as a picture on the system clipboard, to paste into Kojo,
  // a document or a chat. Needs a secure context and clipboard permission.
  async function copySelectionAsPicture() {
    const sel = selectedRef.current;
    const png = sel.length ? exportScratchPadPng({ version: 1, strokes: sel }, { faithful: true }) : null;
    if (!png) {
      setNotice("Select some writing first.");
      return;
    }
    try {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
      setNotice("Copied as a picture. Paste it anywhere.");
    } catch {
      setNotice("Couldn't copy a picture here. Your browser blocked the clipboard.");
    }
  }

  // Sends the circled ink (or a corrected typed expression) to be worked out.
  // Kojo only reads the writing; the server computes the value.
  async function calculateSelection(expression?: string) {
    let input: { image_b64: string } | { expression: string };
    if (expression !== undefined) {
      input = { expression };
    } else {
      const sel = selectedRef.current.filter((st) => !st.h);
      const png = sel.length ? exportScratchPadPng({ version: 1, strokes: sel }) : null;
      if (!png) {
        setNotice("Circle some numbers first.");
        return;
      }
      input = { image_b64: png };
    }
    const run = ++calcRunRef.current;
    setCalc((prev) => ({ busy: true, result: prev?.result ?? null }));
    try {
      const result = await evaluatePadMath(input);
      if (run === calcRunRef.current) setCalc({ busy: false, result });
    } catch (err) {
      if (run !== calcRunRef.current) return;
      setCalc(null);
      setNotice(err instanceof Error && err.message ? err.message : "Kojo couldn't work that out. Try again.");
    }
  }

  // Writes "= value" in pen strokes just right of the selection, sized to it.
  function pasteCalcAnswer(value: string) {
    const b = strokeBounds(selectedRef.current);
    const { text } = normalizeForPen(`= ${value}`);
    const probe = layoutTextAsInk(text, 100000, 1);
    if (!b || probe.strokes.length === 0 || probe.height <= 0) return;
    const scale = Math.min(2.5, Math.max(0.6, ((b.maxY - b.minY) * 0.8) / probe.height));
    const laid = layoutTextAsInk(text, 100000, scale);
    const startX = b.maxX + 16;
    const startY = (b.minY + b.maxY) / 2 - laid.height / 2;
    const prev = localStrokesRef.current;
    const added: Stroke[] = laid.strokes.map((points) => ({
      points: points.map((v, i) => round1(i % 2 === 0 ? startX + v : startY + v)),
    }));
    const next = [...prev, ...added];
    if (next.length > MAX_STROKES_PER_QUESTION || encodeInk(next).length > MAX_STROKES_JSON_CHARS) {
      setNotice("The page is too full to add the answer. Erase something first.");
      return;
    }
    pushHistory(prev);
    commitStrokes(next);
    setSelection([]);
    reveal(added);
  }

  // The toolbar Paste: a picture on the clipboard becomes ink, otherwise ink
  // copied in the pad is pasted. Ctrl+V does the same without the prompt.
  async function pasteFromButton() {
    try {
      // A permission prompt that is ignored never settles, so the read is
      // raced against a timer and the pad's own copy is used instead.
      const items = await Promise.race([
        navigator.clipboard.read(),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("clipboard timeout")), 1500)),
      ]);
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) {
          await importImage(await item.getType(type));
          return;
        }
        if (item.types.includes("text/html")) {
          const html = await (await item.getType("text/html")).text();
          if (/<img\b/i.test(html)) {
            await importFromClipboard([], html, item.types.slice());
            return;
          }
        }
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          if (text.trim() && text !== INK_CLIPBOARD_MARKER) {
            importText(text);
            return;
          }
        }
      }
    } catch {
      /* clipboard read blocked or unsupported: fall through to the pad's own copy */
    }
    if (!pasteInk()) setNotice("Nothing to paste. Copy a picture or some text, or select some ink and copy it.");
  }

  function duplicateSelection() {
    const sel = selectedRef.current;
    if (sel.length === 0) return;
    const prev = localStrokesRef.current;
    if (prev.length + sel.length > MAX_STROKES_PER_QUESTION) {
      setNotice("The page is full. Erase something before duplicating.");
      return;
    }
    const copies = sel.map((s) => translateStroke(s, DUPLICATE_OFFSET, DUPLICATE_OFFSET));
    pushHistory(prev);
    commitStrokes([...prev, ...copies]);
    setSelection(copies);
  }

  // Closes out one pointer's gesture, committing whatever it produced. Used
  // both on a normal pointerup and to recover a gesture whose pointerup the
  // device never delivered (an occasional real failure for stylus input).
  function finalizeGesture(pointerId: number) {
    const gesture = gesturesRef.current.get(pointerId);
    if (!gesture) return;
    gesturesRef.current.delete(pointerId);
    const prev = localStrokesRef.current;
    const { scale } = dimsRef.current;

    if (gesture.kind === "pan") return;

    if (gesture.kind === "shape") {
      clearLive();
      // A tap drops the shape at its default size; a drag sizes it.
      const tap = Math.hypot(gesture.to[0] - gesture.from[0], gesture.to[1] - gesture.from[1]) * scale < SHAPE_TAP_PX;
      const [a, b] = tap ? dropCorners(gesture.id, gesture.from) : [gesture.from, gesture.to];
      const placed = shapeStrokes(gesture.id, a, b, gesture.look);
      if (placed.length === 0) return;
      const next = [...prev, ...placed];
      if (next.length > MAX_STROKES_PER_QUESTION || encodeInk(next).length > MAX_STROKES_JSON_CHARS) {
        setNotice("The page is too full for another shape. Erase something first.");
        return;
      }
      pushHistory(prev);
      commitStrokes(next);
      return;
    }

    if (gesture.kind === "erase") {
      // By identity, not count: a precise erase that trims a stroke's end
      // leaves the count unchanged, and comparing lengths threw that away.
      if (gesture.remaining !== gesture.snapshot) {
        pushHistory(gesture.snapshot);
        commitStrokes(gesture.remaining);
        setSelection([]);
      }
      return;
    }

    if (gesture.kind === "move" || gesture.kind === "scale" || gesture.kind === "rotate") {
      const moved =
        gesture.kind === "move"
          ? Math.abs(gesture.dx) + Math.abs(gesture.dy) >= 1
          : gesture.kind === "scale"
            ? Math.abs(gesture.factor - 1) > 0.005
            : Math.abs(gesture.angle) > 0.002;
      if (!moved) {
        paintStatic();
        drawOverlay();
        return;
      }
      // The sheet has no edges, so nothing is clamped or shifted back.
      const transformed = transformSelection(gesture);
      pushHistory(prev);
      commitStrokes(prev.map((s) => {
        const i = gesture.base.indexOf(s);
        return i >= 0 ? transformed[i] : s;
      }));
      setSelection(transformed);
      return;
    }

    if (gesture.kind === "select") {
      const p = gesture.points;
      // The extent of what was drawn, not first-to-last distance: a closed
      // lasso ends where it began and would otherwise read as a tap.
      let extent = 0;
      for (let i = 2; i < p.length; i += 2) extent = Math.max(extent, Math.hypot(p[i] - p[0], p[i + 1] - p[1]));
      let picked: Stroke[] = [];
      let tapped: Stroke | null = null;
      if (extent * scale < 6) {
        // A tap: pick the stroke nearest the finger, if any.
        tapped = pickStrokeAt(prev, p[0], p[1], { scale, halfWidth: strokeHalfWidth, coarse: gesture.coarse });
        if (tapped) picked = [tapped];
      } else {
        picked = strokesInShape(prev, gesture.mode, p, scale, gesture.wrap);
      }
      if (gesture.add) {
        const held = selectedRef.current;
        // Shift+tap on something already selected takes it back out.
        picked = tapped && held.includes(tapped)
          ? held.filter((s) => s !== tapped)
          : prev.filter((s) => held.includes(s) || picked.includes(s));
      }
      setSelection(picked);
      drawOverlay();
      return;
    }

    if (gesture.hold) window.clearTimeout(gesture.hold.timer);
    // The stroke ends where the pen lifted, not where the smoothed line had
    // got to, so the saved stroke matches the live one to the last pixel.
    let points = gesture.points;
    const tip = gesture.shape ? null : gesture.tip;
    if (tip && Math.hypot(tip[0] - points[points.length - 2], tip[1] - points[points.length - 1]) * scale >= MIN_SAMPLE_STEP_PX) {
      points = points.concat(tip);
    }
    if (points.length < 4) {
      if (!gesture.dots) {
        clearLive();
        return; // a finger tap, not a stroke
      }
      points = [points[0], points[1], points[0] + DOT_LENGTH, points[1]];
    }
    // "Straighten lines": the stroke becomes the straight line between its ends.
    const straighten = prefsRef.current.straighten && !gesture.shape && points.length >= 4;
    const simplified = straighten
      ? roundPoints([points[0], points[1], points[points.length - 2], points[points.length - 1]])
      : gesture.shape
        ? roundPoints(points)
        : roundPoints(simplifyStroke(points, SIMPLIFY_EPSILON_PX / Math.max(0.01, scale)));
    const next = [...prev, { points: simplified, ...gesture.look, ...(straighten ? { p: 1 as const } : {}) }].slice(-MAX_STROKES_PER_QUESTION);
    pushHistory(prev);
    // The static layer picks this stroke up on the very next paint, which
    // React commits synchronously from local state, so clearing the live layer
    // here does not leave a visible gap.
    clearLive();
    commitStrokes(next);
  }

  // A drag that moves the view: finger scrolling, space or the middle button.
  function startPan(e: React.PointerEvent<HTMLDivElement>) {
    containerRef.current?.setPointerCapture(e.pointerId);
    const cam = camRef.current;
    gesturesRef.current.set(e.pointerId, {
      kind: "pan",
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      camX: cam.x,
      camY: cam.y,
    });
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // Only ever recovers THIS pointer id. A different pointer going down is
    // not evidence that this one ended: a stylus drawing while a palm rests on
    // the glass is exactly that case, and treating it as an ended gesture is
    // what cut strokes short.
    if (gesturesRef.current.has(e.pointerId)) finalizeGesture(e.pointerId);
    // Drawing takes the keyboard back from a code editor, so Ctrl+Z undoes ink.
    if (document.activeElement instanceof HTMLElement && isTypingTarget(document.activeElement)) document.activeElement.blur();

    if (e.pointerType === "pen") penDownRef.current.add(e.pointerId);
    // A mouse moves the view with the middle button, or any button while
    // space is held, as in other canvas apps.
    if (e.pointerType === "mouse" && (e.button === 1 || spaceHeldRef.current)) {
      e.preventDefault();
      startPan(e);
      return;
    }
    const press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (e.button === 2 && e.pointerType !== "touch") {
      pressRef.current = { ...press, opens: true };
      if (e.pointerType === "mouse") {
        containerRef.current?.setPointerCapture(e.pointerId);
        return;
      }
      // A pen carries on: its side button is easy to hold by accident while
      // writing, and that stroke must not be lost.
    } else if (menuDismissedAtRef.current === e.timeStamp) {
      pressRef.current = { ...press, opens: false };
    } else if (pressRef.current?.id === e.pointerId) {
      pressRef.current = null;
    }
    if (e.pointerType === "touch") {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Two fingers anywhere zoom the page, whether a finger draws or scrolls.
      // Not while a stylus is down: a resting palm is several touch points at
      // once and must never turn writing into a zoom.
      if (touchesRef.current.size >= 2 && penDownRef.current.size === 0) {
        const [a, b] = Array.from(touchesRef.current.values());
        // The first finger may have started a stroke, scroll or selection drag:
        // drop it, the student meant a pinch.
        for (const id of Array.from(touchesRef.current.keys())) abortGesture(id);
        pinchRef.current = { startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1, startZoom: zoomRef.current };
        containerRef.current?.setPointerCapture(e.pointerId);
        return;
      }
      if (pinchRef.current) return; // a third finger during a pinch does nothing
    }

    if (e.pointerType === "touch" && !allowFingerDraw) {
      // Finger still drives the page, it just does not mark it: drag to
      // move the view, handled here rather than by the browser. touch-action
      // stays "none" so the browser never runs its own multi-touch gesture
      // arbitration, which is what fired pointercancel at an in-progress
      // stylus stroke the moment a second finger landed, discarding it.
      startPan(e);
      return;
    }

    // A stylus eraser tip is only reliably signalled by `button === 5` on the
    // exact event where it made contact. The `buttons` bitmask's eraser bit
    // (0x20) is a live, driver-reported flag, and several Windows Ink /
    // Chromium digitizer combinations leave it spuriously set after the
    // eraser end was last used, turning the NEXT ordinary tip-down into a
    // silent no-op erase: the pen moves, nothing draws, until a full clean
    // erase gesture resets the stuck state. `button` alone does not have that
    // failure mode, so it is the only signal trusted here.
    const stylusEraser = e.pointerType === "pen" && e.button === 5;
    const erasing = tool === "erase" || stylusEraser;

    const container = containerRef.current;
    if (!container) return;
    container.setPointerCapture(e.pointerId);
    const list = localStrokesRef.current;

    if (erasing) {
      gesturesRef.current.set(e.pointerId, {
        kind: "erase",
        pointerId: e.pointerId,
        snapshot: list,
        remaining: list,
      });
      eraseAt(e.pointerId, e.clientX, e.clientY);
      return;
    }

    if (tool === "select") {
      const [x, y] = toLogical(e.clientX, e.clientY);
      const { scale } = dimsRef.current;
      const sel = selectedRef.current;
      const b = sel.length ? strokeBounds(sel) : null;
      // Shift keeps the selection and adds to it, so its handles stay out of the way.
      if (b && !e.shiftKey) {
        const pad = SELECT_PAD_PX / scale;
        const corners: [number, number][] = [
          [b.minX - pad, b.minY - pad],
          [b.maxX + pad, b.minY - pad],
          [b.maxX + pad, b.maxY + pad],
          [b.minX - pad, b.maxY + pad],
        ];
        const hit = corners.findIndex(([cx, cy]) => Math.hypot(cx - x, cy - y) <= HANDLE_HIT_PX / scale);
        const rest = list.filter((s) => !sel.includes(s));
        const [rotX, rotY] = rotateHandleAt(b, scale);
        if (Math.hypot(rotX - x, rotY - y) <= HANDLE_HIT_PX / scale) {
          const cx = (b.minX + b.maxX) / 2;
          const cy = (b.minY + b.maxY) / 2;
          gesturesRef.current.set(e.pointerId, {
            kind: "rotate", pointerId: e.pointerId, cx, cy, startAngle: Math.atan2(y - cy, x - cx), base: sel, rest, angle: 0,
          });
          paintStatic(rest);
          drawOverlay();
          return;
        }
        if (hit >= 0) {
          const [ax, ay] = corners[(hit + 2) % 4];
          const startDist = Math.hypot(corners[hit][0] - ax, corners[hit][1] - ay) || 1;
          gesturesRef.current.set(e.pointerId, {
            kind: "scale", pointerId: e.pointerId, ax, ay, startDist, base: sel, rest, factor: 1,
          });
          paintStatic(rest);
          drawOverlay();
          return;
        }
        if (x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad) {
          gesturesRef.current.set(e.pointerId, {
            kind: "move", pointerId: e.pointerId, startX: x, startY: y, base: sel, rest, dx: 0, dy: 0,
          });
          paintStatic(rest);
          drawOverlay();
          return;
        }
      }
      if (!(e.shiftKey && sel.length)) setSelection([]);
      gesturesRef.current.set(e.pointerId, {
        kind: "select",
        pointerId: e.pointerId,
        mode: selectMode,
        points: [x, y],
        add: e.shiftKey && sel.length > 0,
        wrap: e.ctrlKey || e.metaKey || e.altKey,
        coarse: e.pointerType === "touch",
        preview: [],
      });
      return;
    }

    if (tool === "shapes") {
      const [sx, sy] = toLogical(e.clientX, e.clientY);
      if (shapeIdRef.current === "text") {
        if (pressRef.current?.id !== e.pointerId) placeLabel(sx, sy);
        return;
      }
      clearLive();
      const pen = prefsRef.current;
      gesturesRef.current.set(e.pointerId, {
        kind: "shape",
        pointerId: e.pointerId,
        id: shapeIdRef.current,
        from: [sx, sy],
        to: [sx, sy],
        look: {
          ...(pen.color !== DEFAULT_INK ? { c: pen.color } : {}),
          ...(pen.width !== DEFAULT_WIDTH ? { w: pen.width } : {}),
        },
      });
      scheduleFrame();
      return;
    }

    clearLive();
    const [x, y] = toLogical(e.clientX, e.clientY);
    // The look of this stroke is fixed when it starts, so changing the pen
    // mid-stroke or later never recolors ink already on the page.
    const pen = prefsRef.current;
    const look: StrokeLook =
      tool === "highlight"
        ? { h: 1, c: pen.hlColor, ...(pen.hlWidth !== HIGHLIGHT_WIDTH ? { w: pen.hlWidth } : {}) }
        : {
            ...(pen.color !== DEFAULT_INK ? { c: pen.color } : {}),
            ...(pen.width !== DEFAULT_WIDTH ? { w: pen.width } : {}),
          };
    gesturesRef.current.set(e.pointerId, {
      kind: "draw",
      pointerId: e.pointerId,
      points: [x, y],
      tip: null,
      predict: null,
      filter: createInkFilter(e.clientX, e.clientY, e.timeStamp),
      dots: e.pointerType !== "touch",
      look,
    });
    scheduleFrame();
  }

  // The pen has held still at the end of a stroke: replace the stroke with
  // the shape it looks like, if any. Leaves the stroke alone otherwise.
  function snapShape(pointerId: number) {
    const gesture = gesturesRef.current.get(pointerId);
    if (!gesture || gesture.kind !== "draw" || gesture.shape) return;
    const shape = recognizeShape(gesture.points, gesture.look.h ? HIGHLIGHT_SHAPES : PEN_SHAPES);
    if (!shape) return;
    const p = gesture.points;
    gesture.shape = { kind: shape.kind, base: shape.points, cx: shape.cx, cy: shape.cy, ax: p[p.length - 2], ay: p[p.length - 1] };
    gesture.points = shape.points;
    gesture.tip = null;
    gesture.predict = null;
    gesture.look = shape.straight ? { ...gesture.look, p: 1 } : gesture.look;
    scheduleFrame();
  }

  // After a snap the pen keeps steering the shape: a line's far end follows
  // the pen, any other shape scales and turns around its centre.
  function adjustShape(gesture: Extract<Gesture, { kind: "draw" }>, x: number, y: number) {
    const shape = gesture.shape;
    if (!shape) return;
    if (shape.kind === "line") {
      gesture.points = [shape.base[0], shape.base[1], round1(x), round1(y)];
      return;
    }
    const { cx, cy, ax, ay, base } = shape;
    const startDist = Math.hypot(ax - cx, ay - cy);
    if (startDist < 1) return;
    const factor = Math.max(0.05, Math.hypot(x - cx, y - cy) / startDist);
    let angle = Math.atan2(y - cy, x - cx) - Math.atan2(ay - cy, ax - cx);
    if (Math.abs(angle) < ROTATE_SNAP_RAD) angle = 0;
    const cos = Math.cos(angle) * factor;
    const sin = Math.sin(angle) * factor;
    const out: number[] = [];
    for (let i = 0; i < base.length; i += 2) {
      const dx = base[i] - cx;
      const dy = base[i + 1] - cy;
      out.push(round1(cx + dx * cos - dy * sin), round1(cy + dx * sin + dy * cos));
    }
    gesture.points = out;
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const press = pressRef.current;
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MENU_PRESS_SLOP_PX) {
      pressRef.current = null;
    }
    if (touchesRef.current.has(e.pointerId)) {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pinch = pinchRef.current;
      if (pinch && touchesRef.current.size === 2) {
        const [a, b] = Array.from(touchesRef.current.values());
        previewZoom(
          pinch.startZoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.startDist),
          { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 },
          true,
        );
        return;
      }
    }
    const gesture = gesturesRef.current.get(e.pointerId);
    if (!gesture) {
      // Hovering with the eraser: show where it will act and how big it is.
      // A stylus eraser end reports the eraser bit while hovering. It can be
      // stale after use (see handlePointerDown), but here it only shows the
      // size circle, never erases.
      stylusEraserHoverRef.current = e.pointerType === "pen" && (e.buttons & 32) !== 0;
      if ((toolRef.current === "erase" || stylusEraserHoverRef.current) && e.pointerType !== "touch") {
        hoverRef.current = toLogical(e.clientX, e.clientY);
        scheduleFrame();
      }
      return;
    }

    if (gesture.kind === "pan") {
      const s = camRef.current.scale;
      panTo(gesture.camX - (e.clientX - gesture.startX) / s, gesture.camY - (e.clientY - gesture.startY) / s);
      return;
    }

    if (gesture.kind === "erase") {
      eraseAt(e.pointerId, e.clientX, e.clientY);
      return;
    }

    const at = worldMapper();

    if (gesture.kind === "shape") {
      gesture.to = at(e.clientX, e.clientY);
      scheduleFrame();
      return;
    }

    if (gesture.kind === "move") {
      const [x, y] = at(e.clientX, e.clientY);
      gesture.dx = x - gesture.startX;
      gesture.dy = y - gesture.startY;
      scheduleFrame();
      return;
    }

    if (gesture.kind === "rotate") {
      const [x, y] = at(e.clientX, e.clientY);
      let angle = Math.atan2(y - gesture.cy, x - gesture.cx) - gesture.startAngle;
      const quarter = Math.PI / 2;
      const snapped = Math.round(angle / quarter) * quarter;
      if (Math.abs(angle - snapped) < ROTATE_SNAP_RAD) angle = snapped;
      gesture.angle = angle;
      scheduleFrame();
      return;
    }

    if (gesture.kind === "scale") {
      const [x, y] = at(e.clientX, e.clientY);
      gesture.factor = Math.max(0.1, Math.min(10, Math.hypot(x - gesture.ax, y - gesture.ay) / gesture.startDist));
      scheduleFrame();
      return;
    }

    // getCoalescedEvents returns every sample the browser batched since the
    // last frame. Keeping them is what stops fast writing from coming out
    // sparse and angular, which then transcribes badly.
    const native = e.nativeEvent;
    const events = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];

    if (gesture.kind === "select") {
      const [x, y] = at(e.clientX, e.clientY);
      if (gesture.mode === "box") {
        gesture.points = [gesture.points[0], gesture.points[1], x, y];
      } else {
        for (const evt of events.length ? events : [native]) {
          const [lx, ly] = at(evt.clientX, evt.clientY);
          gesture.points.push(lx, ly);
        }
      }
      // Show what lifting the pen now would pick, so a loose loop is corrected
      // before it grabs the wrong thing rather than after.
      gesture.preview = pickPreview(gesture);
      scheduleFrame();
      return;
    }

    if (gesture.shape) {
      adjustShape(gesture, ...at(e.clientX, e.clientY));
      scheduleFrame();
      return;
    }
    // Each raw sample goes through the speed-adaptive filter (lib/inkView)
    // in screen pixels, where digitizer jitter lives, before it becomes a
    // point. The spline below passes through every point, so unfiltered
    // samples a pixel apart made slow writing visibly wobble. Smoothed
    // samples under MIN_SAMPLE_STEP_PX from the last kept one are dropped. A
    // stroke that reaches the point cap is committed and continued as a new
    // stroke from the same spot, with the same filter, so there is no seam.
    const perPx = 1 / camRef.current.scale;
    const minStep = MIN_SAMPLE_STEP_PX * perPx;
    const samples = events.length ? events : [native];
    let draw: Extract<Gesture, { kind: "draw" }> = gesture;
    for (const [fx, fy] of filterInkBatch(draw.filter, samples)) {
      const [x, y] = at(fx, fy);
      const p: number[] = draw.points;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < minStep) continue;
      if (p.length >= MAX_POINTS_PER_STROKE * 2) {
        const lx = p[p.length - 2];
        const ly = p[p.length - 1];
        const { look, filter } = draw;
        draw.tip = null;
        finalizeGesture(e.pointerId);
        draw = { kind: "draw", pointerId: e.pointerId, points: [lx, ly], tip: null, predict: null, filter, dots: false, look };
        gesturesRef.current.set(e.pointerId, draw);
      }
      draw.points.push(x, y);
    }
    const last = samples[samples.length - 1];
    draw.tip = at(last.clientX, last.clientY);
    // Any real movement restarts the hold-to-snap clock.
    const hold = draw.hold;
    if (!hold || Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > SHAPE_HOLD_SLOP_PX) {
      if (hold) window.clearTimeout(hold.timer);
      const id = e.pointerId;
      draw.hold = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => snapShape(id), SHAPE_HOLD_MS) };
    }
    // Where the pen is about to be, as predicted by the browser, to hide a
    // frame of latency. Drawn for this frame only and never stored. Used only
    // while it is short and carries on the way the pen is going: a guess that
    // swings around at a turn is the flicker at the tip of a live stroke.
    // Not for the highlighter, whose translucent overlap would show a blob.
    draw.predict = null;
    const guess = !draw.look.h && typeof native.getPredictedEvents === "function" ? native.getPredictedEvents()[0] : undefined;
    const tip = draw.tip;
    const pts = draw.points;
    if (guess && tip && pts.length >= 4) {
      const [gx, gy] = at(guess.clientX, guess.clientY);
      const ax = pts[pts.length - 2];
      const ay = pts[pts.length - 1];
      let dirX = tip[0] - ax;
      let dirY = tip[1] - ay;
      if (Math.hypot(dirX, dirY) < 1e-6) {
        dirX = ax - pts[pts.length - 4];
        dirY = ay - pts[pts.length - 3];
      }
      const vx = gx - tip[0];
      const vy = gy - tip[1];
      const reach = Math.hypot(vx, vy);
      const heading = Math.hypot(dirX, dirY);
      if (reach > 0 && reach <= PREDICT_MAX_PX * perPx && heading > 0 && vx * dirX + vy * dirY >= 0.7 * reach * heading) {
        draw.predict = [gx, gy];
      }
    }
    scheduleFrame();
  }

  function endTouch(pointerId: number) {
    penDownRef.current.delete(pointerId);
    touchesRef.current.delete(pointerId);
    if (touchesRef.current.size < 2 && pinchRef.current) {
      pinchRef.current = null;
      commitZoomPreview();
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    endTouch(e.pointerId);
    const press = pressRef.current;
    if (press?.id === e.pointerId) {
      pressRef.current = null;
      if (e.type === "pointerup") {
        abortGesture(e.pointerId);
        if (press.opens) openMenu(press.x, press.y);
        return;
      }
    }
    finalizeGesture(e.pointerId);
  }

  // Right-clicking acts on what is under the pointer: the selection if it is
  // inside it, else the stroke there, else the page.
  function openMenu(x: number, y: number) {
    const at = toLogical(x, y);
    const { scale } = dimsRef.current;
    const b = strokeBounds(selectedRef.current);
    const pad = SELECT_PAD_PX / scale;
    const inside = b && at[0] >= b.minX - pad && at[0] <= b.maxX + pad && at[1] >= b.minY - pad && at[1] <= b.maxY + pad;
    if (!inside) {
      const hit = pickStrokeAt(localStrokesRef.current, at[0], at[1], { scale, halfWidth: strokeHalfWidth });
      setSelection(hit ? [hit] : []);
    }
    const ink = strokeBounds(selectedRef.current);
    const s = camRef.current.scale;
    setMenu({ x, y, at, ...(ink ? { ink: { top: y + (ink.minY - at[1]) * s, bottom: y + (ink.maxY - at[1]) * s } } : {}) });
  }

  // With another tool in hand the selection only existed for the menu, so it
  // goes too and the pen writes on. `toSelect` keeps it, to be moved about.
  function closeMenu(toSelect = false) {
    setMenu(null);
    if (toSelect) setTool("select");
    else if (toolRef.current !== "select") setSelection([]);
  }

  function handlePointerLeave(e: React.PointerEvent<HTMLDivElement>) {
    hoverRef.current = null;
    scheduleFrame();
    handlePointerUp(e);
  }

  // Throws a pointer's in-progress gesture away without committing it.
  function abortGesture(pointerId: number) {
    const gesture = gesturesRef.current.get(pointerId);
    if (!gesture) return;
    gesturesRef.current.delete(pointerId);
    // An abandoned erase, move or resize has been previewing its result on the
    // static layer without committing it, so the real strokes are put back.
    if (gesture.kind === "erase" || gesture.kind === "move" || gesture.kind === "scale" || gesture.kind === "rotate") paintStatic();
    else if (gesture.kind === "draw") {
      if (gesture.hold) window.clearTimeout(gesture.hold.timer);
      clearLive();
    } else if (gesture.kind === "shape") clearLive();
    drawOverlay();
  }

  function handlePointerCancel(e: React.PointerEvent<HTMLDivElement>) {
    if (pressRef.current?.id === e.pointerId) pressRef.current = null;
    endTouch(e.pointerId);
    abortGesture(e.pointerId);
  }

  function undo() {
    const prev = history[history.length - 1];
    if (!prev) return;
    // Read now: the updater runs after commitStrokes has already moved the ref.
    const current = localStrokesRef.current;
    setRedoStack((r) => [...r, current].slice(-HISTORY_LIMIT));
    setHistory((h) => h.slice(0, -1));
    commitStrokes(prev);
    setSelection([]);
  }

  function redo() {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    const current = localStrokesRef.current;
    setRedoStack((r) => r.slice(0, -1));
    setHistory((h) => [...h, current].slice(-HISTORY_LIMIT));
    commitStrokes(next);
    setSelection([]);
  }

  function clearAll() {
    if (localStrokesRef.current.length === 0) return;
    pushHistory(localStrokesRef.current);
    commitStrokes([]);
    setSelection([]);
  }

  // Zooming keeps one point of the sheet under the fingers, the pointer or
  // the view's centre (anchorCamera). A pinch or Ctrl+wheel in progress is
  // shown as a GPU scale of the painted sheet, and the canvases are rebuilt
  // once it settles, or at once if the view runs past what they cover.
  // Rebuilding on every wheel tick or pinch frame is what made zoom stiff.
  // `wx, wy`: the point a pinch holds under the fingers.
  const previewRef = useRef<{ wx: number; wy: number } | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  // A client point as a point in the view (inside the border).
  function viewPoint(container: HTMLDivElement, clientX: number, clientY: number): [number, number] {
    const rect = container.getBoundingClientRect();
    const { viewW, viewH } = dimsRef.current;
    return [
      Math.min(viewW, Math.max(0, clientX - rect.left - container.clientLeft)),
      Math.min(viewH, Math.max(0, clientY - rect.top - container.clientTop)),
    ];
  }

  // `pin`: a pinch holds the point that was under the fingers when it began,
  // so the sheet follows the fingers as they move (zoom and pan together); a
  // wheel zooms toward wherever the pointer is now.
  function previewZoom(requested: number, anchor: { clientX: number; clientY: number }, pin = false) {
    const container = containerRef.current;
    if (!container) return;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, requested));
    const [ax, ay] = viewPoint(container, anchor.clientX, anchor.clientY);
    const held = pin ? previewRef.current : null;
    const [wx, wy] = held ? [held.wx, held.wy] : viewToWorld(ax, ay);
    camRef.current = anchorCamera(dimsRef.current.base * next, wx, wy, ax, ay);
    previewRef.current = { wx, wy };
    zoomRef.current = next;
    setZoom(next);
    applyTransform();
    if (!viewCovered()) {
      commitZoomPreview();
      return;
    }
    if (settleTimerRef.current != null) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(commitZoomPreview, ZOOM_SETTLE_MS);
  }

  function commitZoomPreview() {
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (!previewRef.current) return;
    previewRef.current = null;
    rebuild();
  }

  function setZoomTo(requested: number, anchor?: { clientX: number; clientY: number }) {
    const container = containerRef.current;
    if (!container) return;
    commitZoomPreview();
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, requested));
    if (Math.abs(next - zoomRef.current) < 0.001) return;
    const { viewW, viewH, base } = dimsRef.current;
    const [ax, ay] = anchor ? viewPoint(container, anchor.clientX, anchor.clientY) : [viewW / 2, viewH / 2];
    const [wx, wy] = viewToWorld(ax, ay);
    camRef.current = anchorCamera(base * next, wx, wy, ax, ay);
    zoomRef.current = next;
    setZoom(next);
    rebuild();
  }

  // The fit button: all the ink in view, centred, no closer than 100%. An
  // empty pad goes back to where a fresh one starts.
  function fitToInk() {
    commitZoomPreview();
    const { viewW, viewH, base } = dimsRef.current;
    const b = strokeBounds(localStrokesRef.current);
    const fit = b
      ? fitCamera(b, viewW, viewH, base, { minZoom: MIN_ZOOM, maxZoom: 1, padPx: FIT_PAD_PX })
      : { zoom: 1, cam: { x: 0, y: 0, scale: base } };
    zoomRef.current = fit.zoom;
    camRef.current = fit.cam;
    setZoom(fit.zoom);
    rebuild();
  }

  // Dragging a size slider changes the ink on every tick but is one undo step.
  // Set to what the last tick committed until the slider is let go.
  const resizeRunRef = useRef<Stroke[] | null>(null);

  function endResize() {
    resizeRunRef.current = null;
  }

  // Changes the look of the selected ink, pen and highlighter strokes each by
  // their own values. The pen in hand keeps its own look.
  function restyleSelection(look: PadRestyle) {
    const sel = selectedRef.current;
    if (sel.length === 0) return;
    const prev = localStrokesRef.current;
    const changed = restyleStrokes(sel, look, LOOK_DEFAULTS);
    const swap = new Map(sel.map((stroke, i) => [stroke, changed[i]]));
    const next = prev.map((stroke) => swap.get(stroke) ?? stroke);
    if (resizeRunRef.current !== prev) pushHistory(prev);
    resizeRunRef.current = look.w !== undefined || look.hlW !== undefined ? next : null;
    commitStrokes(next);
    setSelection(changed);
  }

  function pickInkColor(color: string) {
    setPrefs((p) => ({ ...p, color }));
  }

  function pickInkWidth(width: number) {
    setPrefs((p) => ({ ...p, width }));
  }

  function pickHighlightWidth(width: number) {
    setPrefs((p) => ({ ...p, hlWidth: width }));
  }

  function savePreset(kind: PadPresetKind) {
    setPrefs((p) =>
      kind === "pen"
        ? { ...p, penPresets: [...p.penPresets, { color: p.color, width: p.width }].slice(0, PAD_MAX_PRESETS) }
        : { ...p, hlPresets: [...p.hlPresets, { color: p.hlColor, width: p.hlWidth }].slice(0, PAD_MAX_PRESETS) },
    );
  }

  function applyPreset(kind: PadPresetKind, index: number) {
    setPrefs((p) => {
      const preset = (kind === "pen" ? p.penPresets : p.hlPresets)[index];
      if (!preset) return p;
      return kind === "pen" ? { ...p, color: preset.color, width: preset.width } : { ...p, hlColor: preset.color, hlWidth: preset.width };
    });
  }

  function deletePreset(kind: PadPresetKind, index: number) {
    setPrefs((p) =>
      kind === "pen"
        ? { ...p, penPresets: p.penPresets.filter((_, i) => i !== index) }
        : { ...p, hlPresets: p.hlPresets.filter((_, i) => i !== index) },
    );
  }

  function pickHighlightColor(color: string) {
    setPrefs((p) => ({ ...p, hlColor: color }));
  }

  function chooseTool(next: Tool, mode?: SelectMode) {
    if (mode) setSelectMode(mode);
    setTool(next);
    if (next !== "select") setSelection([]);
    if (next !== "erase") {
      hoverRef.current = null;
      scheduleFrame();
    }
  }

  function chooseShape(id: ShapeId) {
    setShapeId(id);
    if (toolRef.current !== "shapes") chooseTool("shapes");
  }

  // A text label is the typed words drawn in pen strokes at the tapped spot,
  // then selected so it can be moved or resized like pasted text.
  function placeLabel(x: number, y: number) {
    const typed = labelTextRef.current.trim();
    if (!typed) {
      setNotice("Type the label first, then tap where it goes.");
      return;
    }
    const { text } = normalizeForPen(typed);
    const laid = layoutTextAsInk(text, 520, PASTED_TEXT_SCALE);
    if (laid.strokes.length === 0) {
      setNotice("There's no text to draw in that label.");
      return;
    }
    const pen = prefsRef.current;
    const look = pen.color !== DEFAULT_INK ? { c: pen.color } : {};
    const placed: Stroke[] = laid.strokes.map((points) => ({
      points: points.map((v, i) => round1(i % 2 === 0 ? x + v : y + v)),
      ...look,
    }));
    const prev = localStrokesRef.current;
    const next = [...prev, ...placed];
    if (next.length > MAX_STROKES_PER_QUESTION || encodeInk(next).length > MAX_STROKES_JSON_CHARS) {
      setNotice("The page is too full for that label. Erase something first.");
      return;
    }
    pushHistory(prev);
    commitStrokes(next);
    setSelection(placed);
    setTool("select");
  }

  function toggleFingerDraw() {
    setAllowFingerDraw((v) => {
      const next = !v;
      localStorage.setItem(scopeKey("nosey_scratchpad_finger"), next ? "1" : "0");
      return next;
    });
  }

  // Where pasted ink goes: under the ink already there, lined up with its
  // left edge, or near the view's top-left on an empty pad.
  function pasteOrigin(): [number, number] {
    if (pasteAtRef.current) return pasteAtRef.current;
    const b = strokeBounds(localStrokesRef.current);
    if (b) return [b.minX, b.maxY + 40];
    const [x, y] = viewToWorld(0, 0);
    const s = camRef.current.scale;
    return [x + 40 / s, y + 40 / s];
  }

  // Pans to ink that landed out of view, its top-left near the view's.
  function reveal(added: Stroke[]) {
    const b = strokeBounds(added);
    if (!b) return;
    const { viewW, viewH } = dimsRef.current;
    const [x0, y0] = viewToWorld(0, 0);
    const [x1, y1] = viewToWorld(viewW, viewH);
    if (b.minX >= x0 && b.minY >= y0 && b.maxX <= x1 && b.maxY <= y1) return;
    const s = camRef.current.scale;
    panTo(b.minX - 40 / s, b.minY - 40 / s);
  }

  // Pasting a picture of handwriting traces it into pen strokes, below
  // whatever is already on the page (see lib/inkTrace.ts).
  // Returns false only when the bytes are not a readable image, so a caller
  // with other candidates (Samsung Notes and Word paste HTML or untyped files)
  // can try the next one. quiet: leave the "couldn't read" notice to the caller.
  async function importImage(file: Blob, quiet = false): Promise<boolean> {
    setNotice("Tracing your image...");
    try {
      const bitmap = await createImageBitmap(file);
      const down = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * down));
      const h = Math.max(1, Math.round(bitmap.height * down));
      const surface = document.createElement("canvas");
      surface.width = w;
      surface.height = h;
      const ctx = surface.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no canvas");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      const image = ctx.getImageData(0, 0, w, h);
      // Let the notice paint before the tracer holds the thread.
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      const traced = traceInk({ data: image.data, width: w, height: h });
      if (traced.strokes.length === 0) {
        setNotice("Couldn't find any writing in that image.");
        return true;
      }
      const prev = localStrokesRef.current;
      const [startX, startY] = pasteOrigin();
      const fit = Math.min(2, ((SCRATCH_PAD_LOGICAL_WIDTH - 80) * 0.6) / traced.width);
      const imported = traced.strokes.map((points) => ({
        points: points.map((v, i) => round1(i % 2 === 0 ? startX + v * fit : startY + v * fit)),
      }));
      const next = [...prev, ...imported];
      if (next.length > MAX_STROKES_PER_QUESTION || encodeInk(next).length > MAX_STROKES_JSON_CHARS) {
        setNotice("That image is too detailed to add. Crop it to the part you need.");
        return true;
      }
      pushHistory(prev);
      commitStrokes(next);
      // Straight into select mode, so the new ink can be dragged into place or
      // resized right away.
      setTool("select");
      setSelection(imported);
      setNotice("Added your image as ink. Drag it into place or resize it with the corners.");
      reveal(imported);
      return true;
    } catch {
      if (!quiet) setNotice("Couldn't read that image.");
      return false;
    }
  }

  // Pasted text is written onto the page in pen strokes (lib/textToInk.ts),
  // below whatever is already there, then selected so it can be moved or
  // resized. Capped at PASTE_TEXT_MAX_WORDS: longer text is refused whole,
  // before any layout work, since the pad could not hold it anyway.
  function importText(raw: string) {
    const trimmed = raw.trim();
    if (countWords(trimmed) > PASTE_TEXT_MAX_WORDS || trimmed.length > PASTE_TEXT_MAX_CHARS) {
      setNotice(`That's too long to draw. Paste up to ${PASTE_TEXT_MAX_WORDS} words.`);
      return;
    }
    const { text, replaced } = normalizeForPen(trimmed);
    const laid = layoutTextAsInk(text, SCRATCH_PAD_LOGICAL_WIDTH - 80, PASTED_TEXT_SCALE);
    if (laid.strokes.length === 0) {
      setNotice("There's no text to draw in what you pasted.");
      return;
    }
    const prev = localStrokesRef.current;
    const [startX, startY] = pasteOrigin();
    const imported: Stroke[] = laid.strokes.map((points) => ({
      points: points.map((v, i) => round1(i % 2 === 0 ? startX + v : startY + v)),
    }));
    const next = [...prev, ...imported];
    if (next.length > MAX_STROKES_PER_QUESTION || encodeInk(next).length > MAX_STROKES_JSON_CHARS) {
      setNotice("The page is too full for that much text. Erase something or paste less.");
      return;
    }
    pushHistory(prev);
    commitStrokes(next);
    setTool("select");
    setSelection(imported);
    setNotice(
      replaced > 0
        ? "Added your text as ink. A few symbols it can't draw show as ?."
        : "Added your text as ink. Drag it into place or resize it with the corners.",
    );
    reveal(imported);
  }

  // Pasted content that is not a plain image item: files with no type, or an
  // HTML snippet carrying an <img> (what Samsung Notes and Office put on the
  // clipboard). Each candidate is tried until one reads as a picture.
  async function importFromClipboard(files: Blob[], html: string, types: string[]) {
    for (const file of files) if (await importImage(file, true)) return;
    const src = html ? new DOMParser().parseFromString(html, "text/html").querySelector("img")?.getAttribute("src") : null;
    if (src) {
      try {
        const blob = await (await fetch(src)).blob();
        if (await importImage(blob, true)) return;
      } catch {
        /* a link the page cannot fetch (another site, a local file): fall through */
      }
    }
    const seen = types.length ? ` (it had: ${types.join(", ")})` : "";
    setNotice(`Couldn't find a picture in what you pasted${seen}. Try pasting a screenshot of your writing.`);
  }

  // Window-level handlers need the latest closures but are attached once.
  // zoomBy(0) resets to 100%.
  function zoomBy(factor: number) {
    setZoomTo(factor === 0 ? 1 : zoomRef.current * factor);
  }
  function setSpacePan(on: boolean) {
    spaceHeldRef.current = on;
    containerRef.current?.classList.toggle("is-space-pan", on);
  }
  const actionsRef = useRef({ deleteSelection, undo, redo, importImage, importFromClipboard, importText, setSelection, copySelection, cutSelection, pasteInk, setNotice, zoomBy, setZoomTo, previewZoom, panBy, fitToInk, setSpacePan, closeMenu });
  actionsRef.current = { deleteSelection, undo, redo, importImage, importFromClipboard, importText, setSelection, copySelection, cutSelection, pasteInk, setNotice, zoomBy, setZoomTo, previewZoom, panBy, fitToInk, setSpacePan, closeMenu };

  // Ctrl+wheel (and a trackpad pinch, which arrives the same way) zooms toward
  // the pointer; a plain wheel or a two-finger trackpad scroll over the pad
  // moves the view. Attached natively because React's wheel listener is
  // passive and could not stop the browser scrolling or zooming the page.
  useEffect(() => {
    // On the window, not the canvas: the pad covers the screen, and a Ctrl+wheel
    // or trackpad pinch anywhere over it must zoom the pad, never the browser.
    function onWheel(e: WheelEvent) {
      if (e.ctrlKey) {
        if (!padOwnsPointer(e.target, containerRef.current)) return;
        e.preventDefault();
        actionsRef.current.previewZoom(zoomRef.current * Math.exp(-e.deltaY * 0.01), { clientX: e.clientX, clientY: e.clientY });
        return;
      }
      const container = containerRef.current;
      if (!container || !(e.target instanceof Node) || !container.contains(e.target)) return;
      e.preventDefault();
      // Lines and pages (some mice, Firefox) to pixels.
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? container.clientHeight : 1;
      // Shift turns a plain mouse wheel sideways.
      const sideways = e.shiftKey && e.deltaX === 0;
      actionsRef.current.panBy((sideways ? e.deltaY : e.deltaX) * unit, (sideways ? 0 : e.deltaY) * unit);
    }
    // Safari's own pinch-zoom gesture.
    const stopGesture = (e: Event) => {
      if (padOwnsPointer(e.target, containerRef.current)) e.preventDefault();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("gesturestart", stopGesture);
    window.addEventListener("gesturechange", stopGesture);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("gesturestart", stopGesture);
      window.removeEventListener("gesturechange", stopGesture);
    };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && menuOpenRef.current) {
        // Closes the menu only, not the pad behind it.
        e.stopImmediatePropagation();
        actionsRef.current.closeMenu();
        return;
      }
      if (!padTakesKeys(e.target, containerRef.current)) return;
      // Space held turns a mouse drag into a pan. Over the drawing area always;
      // elsewhere not on a focused button, where space presses it.
      if (
        e.key === " " &&
        (pointerOverRef.current || !(e.target instanceof Element && e.target.closest("button, a, [role='button']")))
      ) {
        e.preventDefault();
        if (!e.repeat) actionsRef.current.setSpacePan(true);
        return;
      }
      const hasSelection = selectedRef.current.length > 0;
      if ((e.key === "Delete" || e.key === "Backspace") && hasSelection) {
        e.preventDefault();
        actionsRef.current.deleteSelection();
      } else if (e.key === "Escape" && hasSelection) {
        // Clears the selection without also closing the whole pad.
        e.stopImmediatePropagation();
        actionsRef.current.setSelection([]);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        actionsRef.current.undo();
      } else if ((e.ctrlKey || e.metaKey) && ((e.shiftKey && e.key.toLowerCase() === "z") || e.key.toLowerCase() === "y")) {
        e.preventDefault();
        actionsRef.current.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && hasSelection) {
        e.preventDefault();
        actionsRef.current.copySelection();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x" && hasSelection) {
        e.preventDefault();
        actionsRef.current.cutSelection();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        actionsRef.current.zoomBy(ZOOM_STEP);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "-" || e.key === "_")) {
        e.preventDefault();
        actionsRef.current.zoomBy(1 / ZOOM_STEP);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        actionsRef.current.zoomBy(0);
      } else if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === "Digit1") {
        e.preventDefault();
        actionsRef.current.fitToInk();
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.key !== " " || !spaceHeldRef.current) return;
      // A focused button would otherwise click on the space's release.
      e.preventDefault();
      actionsRef.current.setSpacePan(false);
    }
    const releaseSpace = () => actionsRef.current.setSpacePan(false);
    function onPaste(e: ClipboardEvent) {
      if (!padTakesKeys(e.target, containerRef.current)) return;
      const data = e.clipboardData;
      if (!data) return;
      // Everything is read now: clipboard data is gone once the handler returns.
      const files: Blob[] = Array.from(data.files ?? []);
      for (const item of Array.from(data.items ?? [])) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file && !files.includes(file)) files.push(file);
      }
      const html = data.getData("text/html");
      const types = Array.from(data.types ?? []);
      if (files.length > 0 || /<img\b/i.test(html)) {
        e.preventDefault();
        void actionsRef.current.importFromClipboard(files, html, types);
        return;
      }
      // Text (not the pad's own ink marker) is drawn onto the page as ink.
      const text = data.getData("text/plain");
      if (text.trim() && text !== INK_CLIPBOARD_MARKER) {
        e.preventDefault();
        actionsRef.current.importText(text);
        return;
      }
      // No picture on the clipboard: paste ink copied inside the pad, if any.
      if (actionsRef.current.pasteInk()) {
        e.preventDefault();
      } else if (types.length > 0) {
        e.preventDefault();
        actionsRef.current.setNotice(`That isn't a picture (it had: ${types.join(", ")}). Paste a screenshot of your writing.`);
      }
    }
    // Capture phase, so Escape can be claimed before the modal's own handler.
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", releaseSpace);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", releaseSpace);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const hasSelection = selected.length > 0;
  const selection = useMemo(() => selectionLook(selected, LOOK_DEFAULTS), [selected]);

  const railActions: PadRailActions = {
    chooseTool,
    chooseShape,
    setLabelText,
    setColor: pickInkColor,
    setWidth: pickInkWidth,
    setHlColor: pickHighlightColor,
    setHlWidth: pickHighlightWidth,
    setEraseMode: (eraseMode) => setPrefs((p) => ({ ...p, eraseMode })),
    setEraserPx: (eraserPx) => setPrefs((p) => ({ ...p, eraserPx })),
    setStraighten: (straighten) => setPrefs((p) => ({ ...p, straighten })),
    savePreset,
    applyPreset,
    deletePreset,
    undo,
    redo,
    clear: clearAll,
    paste: () => void pasteFromButton(),
    copy: copySelection,
    copyPicture: () => void copySelectionAsPicture(),
    calculate: () => void calculateSelection(),
    duplicate: duplicateSelection,
    deleteSelection,
    restyle: restyleSelection,
    endRestyle: endResize,
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    zoomReset: () => zoomBy(0),
    fit: fitToInk,
    toggleFinger: toggleFingerDraw,
  };
  const limits = { penWidth: PEN_WIDTH_RANGE, hlWidth: HIGHLIGHT_WIDTH_RANGE, eraser: [ERASER_MIN_PX, ERASER_MAX_PX] as [number, number], zoom: [MIN_ZOOM, MAX_ZOOM] as [number, number] };

  const menuActions: PadMenuActions = {
    restyle: restyleSelection,
    endRestyle: endResize,
    copy: () => {
      copySelection();
      closeMenu();
    },
    duplicate: () => {
      duplicateSelection();
      closeMenu(true);
    },
    calculate: () => {
      closeMenu(true);
      void calculateSelection();
    },
    deleteSelection,
    chooseTool: (next) => {
      closeMenu();
      chooseTool(next);
    },
    paste: () => {
      pasteAtRef.current = menu?.at ?? null;
      closeMenu();
      void pasteFromButton().finally(() => {
        pasteAtRef.current = null;
      });
    },
    undo: () => {
      closeMenu();
      undo();
    },
    redo: () => {
      closeMenu();
      redo();
    },
    fit: () => {
      closeMenu();
      fitToInk();
    },
    dismiss: (pressedAt) => {
      menuDismissedAtRef.current = pressedAt ?? null;
      closeMenu();
    },
  };

  return (
    <div className="scratchpad-canvas-wrap">
      {calc && hasSelection ? (
        <PadCalcBar
          busy={calc.busy}
          result={calc.result}
          onPaste={(value) => pasteCalcAnswer(value)}
          onRecalculate={(expression) => void calculateSelection(expression)}
          onClose={() => {
            calcRunRef.current += 1;
            setCalc(null);
          }}
        />
      ) : null}
      {notice ? (
        <p className="scratchpad-notice" role="status">
          {notice}
        </p>
      ) : null}
      {onEdgeDrag ? <EdgeGrip edge="top" onDrag={onEdgeDrag} /> : null}
      <div
        ref={stageRef}
        className="pad-stage"
        // Never the browser's menu over the pad, whichever way it was asked
        // for (a long press too). Fields keep theirs, for paste and spelling.
        onContextMenu={(e) => {
          if (!isTypingTarget(e.target)) e.preventDefault();
        }}
      >
      {/* The box takes the input, not a canvas: the canvases cover the view
          plus a margin, and mid-zoom they may not reach every edge of it. */}
      <div
        ref={containerRef}
        className={`scratchpad-canvas-container scratchpad-camera${tool === "erase" ? " is-erasing" : ""}${
          tool === "select" ? " is-selecting" : ""
        }${allowFingerDraw ? "" : " allows-scroll"}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") pointerOverRef.current = false;
          handlePointerLeave(e);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") pointerOverRef.current = true;
        }}
      >
        <div ref={sheetRef} className="scratchpad-sheet">
          <canvas ref={paperCanvasRef} className="scratchpad-canvas scratchpad-canvas--paper" aria-hidden="true" />
          <canvas ref={staticCanvasRef} className="scratchpad-canvas scratchpad-canvas--static" aria-hidden="true" />
          <canvas ref={overlayCanvasRef} className="scratchpad-canvas scratchpad-canvas--overlay" aria-hidden="true" />
          <canvas ref={liveCanvasRef} className="scratchpad-canvas scratchpad-canvas--live" aria-hidden="true" />
        </div>
      </div>
      <PadToolRail
        layout={railLayout}
        tool={tool}
        shapeId={shapeId}
        labelText={labelText}
        selectMode={selectMode}
        prefs={prefs}
        limits={limits}
        selection={selection}
        calcActive={calc !== null}
        calcBusy={calc?.busy ?? false}
        canUndo={history.length > 0}
        canRedo={redoStack.length > 0}
        canClear={localStrokes.length > 0}
        zoom={zoom}
        allowFingerDraw={allowFingerDraw}
        actions={railActions}
      />
      </div>
      {menu ? (
        <PadContextMenu
          x={menu.x}
          y={menu.y}
          ink={menu.ink}
          selection={menu.ink ? selection : null}
          tool={tool}
          limits={limits}
          canUndo={history.length > 0}
          canRedo={redoStack.length > 0}
          actions={menuActions}
        />
      ) : null}
      {onEdgeDrag ? <EdgeGrip edge="bottom" onDrag={onEdgeDrag} /> : null}
    </div>
  );
}

// A bar on the drawing area's top or bottom edge that drags it taller or
// shorter. Pointer events, so a stylus or finger works (iPad is the main user).
function EdgeGrip({
  edge,
  onDrag,
}: {
  edge: "top" | "bottom";
  onDrag: (edge: "top" | "bottom", phase: "start" | "move" | "end", dy: number) => void;
}) {
  const startYRef = useRef<number | null>(null);
  return (
    <div
      className={`scratchpad-edge-grip scratchpad-edge-grip--${edge}`}
      role="separator"
      aria-orientation="horizontal"
      aria-label={edge === "top" ? "Drag up for more drawing space" : "Drag down for more drawing space"}
      title={edge === "top" ? "Drag up for more space" : "Drag down for more space"}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.target as Element).setPointerCapture(e.pointerId);
        startYRef.current = e.clientY;
        onDrag(edge, "start", 0);
      }}
      onPointerMove={(e) => {
        if (startYRef.current == null) return;
        onDrag(edge, "move", e.clientY - startYRef.current);
      }}
      onPointerUp={(e) => {
        if (startYRef.current == null) return;
        onDrag(edge, "end", e.clientY - startYRef.current);
        startYRef.current = null;
      }}
      onPointerCancel={() => {
        startYRef.current = null;
      }}
    >
      <span />
    </div>
  );
}

// ── Question annotations ─────────────────────────────────────────────────────

// Session only: kept while the page is open (closing and reopening the pad, or
// moving between questions, keeps them), gone on refresh. Keyed by question
// text. Never sent to the server.
// width is the question box's width when annotating began: the text is held
// at it (full size) so it never re-wraps out from under the marks, and only
// scales down if the pad is later made narrower.
type QuestionMarks = { width: number | null; strokes: Stroke[] };
const questionAnnotations = new Map<string, QuestionMarks>();

function QuestionAnnotator({
  questionKey,
  content,
  active,
  look,
  strokes,
  width,
  onLock,
  onStrokesChange,
}: {
  questionKey: string;
  content: ReactNode;
  active: boolean;
  look: StrokeLook;
  strokes: Stroke[];
  width: number | null;
  onLock: (width: number) => void;
  onStrokesChange: (strokes: Stroke[]) => void;
}) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<Stroke | null>(null);
  const [box, setBox] = useState({ avail: 0, h: 0 });
  const locked = (active || strokes.length > 0) && width !== null;
  const lockWidth = width ?? box.avail;
  const scale = lockWidth > 0 && box.avail > 0 ? Math.min(1, box.avail / lockWidth) : 1;

  // Annotating starts at the box's current width, so the text keeps its size.
  useLayoutEffect(() => {
    if ((active || strokes.length > 0) && width === null && outerRef.current) {
      onLock(Math.max(1, Math.round(outerRef.current.clientWidth)));
    }
  });

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return undefined;
    const measure = () => setBox({ avail: outer.clientWidth, h: inner.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [locked, questionKey]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, lockWidth);
    const h = Math.max(1, box.h);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = ctxOf(canvas);
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const list = liveRef.current ? [...strokes, liveRef.current] : strokes;
    drawAllStrokes(ctx, list, 1);
  }, [strokes, box.h, lockWidth]);

  useEffect(() => {
    paint();
  }, [paint, locked]);

  // Same pen handling as the pad: every coalesced sample, smoothed, painted
  // once per frame rather than once per pointer event.
  const filterRef = useRef<InkFilter | null>(null);
  const frameRef = useRef<number | null>(null);
  const paintRef = useRef(paint);
  useEffect(() => {
    paintRef.current = paint;
  }, [paint]);
  useEffect(() => () => {
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
  }, []);
  function schedulePaint() {
    if (frameRef.current != null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      paintRef.current();
    });
  }

  function toLocal(clientX: number, clientY: number): [number, number] {
    const rect = innerRef.current!.getBoundingClientRect();
    return [round1((clientX - rect.left) / scale), round1((clientY - rect.top) / scale)];
  }

  function addSamples(e: ReactPointerEvent) {
    const live = liveRef.current;
    const filter = filterRef.current;
    if (!live || !filter) return;
    const native = e.nativeEvent;
    const events = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
    for (const [fx, fy] of filterInkBatch(filter, events.length ? events : [native])) {
      if (live.points.length >= MAX_POINTS_PER_STROKE) break;
      const [x, y] = toLocal(fx, fy);
      const p = live.points;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) * scale < MIN_SAMPLE_STEP_PX) continue;
      p.push(x, y);
    }
    schedulePaint();
  }

  if (!locked) {
    return (
      <div ref={outerRef}>
        <div ref={innerRef}>{content}</div>
      </div>
    );
  }

  return (
    <div ref={outerRef} className="scratchpad-annotate-outer" style={{ height: box.h * scale }}>
      <div
        ref={innerRef}
        className="scratchpad-annotate-inner"
        style={{ width: lockWidth, transform: scale < 1 ? `scale(${scale})` : undefined }}
      >
        {content}
        <canvas
          ref={canvasRef}
          className={`scratchpad-annotate-canvas${active ? " is-active" : ""}`}
          onContextMenu={(e) => {
            if (active) e.preventDefault();
          }}
          onPointerDown={(e) => {
            if (!active) return;
            e.preventDefault();
            (e.target as Element).setPointerCapture(e.pointerId);
            filterRef.current = createInkFilter(e.clientX, e.clientY, e.timeStamp);
            liveRef.current = { ...look, points: toLocal(e.clientX, e.clientY) };
            paint();
          }}
          onPointerMove={addSamples}
          onPointerUp={(e) => {
            const live = liveRef.current;
            liveRef.current = null;
            filterRef.current = null;
            if (!live) return;
            // End where the pen lifted, as the pad does.
            const [x, y] = toLocal(e.clientX, e.clientY);
            const p = live.points;
            if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) * scale >= MIN_SAMPLE_STEP_PX) p.push(x, y);
            onStrokesChange([...strokes, { ...live, points: simplifyStroke(p, 0.6) }]);
          }}
          onPointerCancel={() => {
            liveRef.current = null;
            filterRef.current = null;
            paint();
          }}
        />
      </div>
    </div>
  );
}

// ── Modal shell ──────────────────────────────────────────────────────────────

// The question keeps about two lines when the top grip squeezes it.
const QUESTION_MIN_HEIGHT = 44;
// Resizing never squeezes the drawing area below this, and the pad never grows
// past this share of the screen.
const CANVAS_MIN_HEIGHT = 180;
const MODAL_MAX_VIEWPORT = 0.96;

type ScratchPadModalProps = {
  questionText: string;
  data: ScratchPadData;
  onChange: (data: ScratchPadData) => void;
  paperStyle: PaperStyle;
  onPaperStyleChange: (style: PaperStyle) => void;
  onClose: () => void;
  // A typed answer next to the ink ([[scratchpad:text]] / [[scratchpad:code]]
  // lesson pads). Adds a Type | Draw switch; the pad opens on Type.
  typing?: {
    mode: "text" | "code";
    language: string | null;
    value: string;
    onChange: (value: string) => void;
  };
  help?: ReactNode;
};

type SizeState = "comfortable" | "large" | "full";

export function ScratchPadModal({
  questionText,
  data,
  onChange,
  paperStyle,
  onPaperStyleChange,
  onClose,
  typing,
  help,
}: ScratchPadModalProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const showHelp = help != null && helpOpen;
  const [tab, setTab] = useState<"type" | "draw">(typing ? "type" : "draw");
  const showTyping = typing != null && tab === "type";
  const [size, setSize] = useState<SizeState>(
    () => (localStorage.getItem(scopeKey("nosey_scratchpad_size")) as SizeState | null) ?? "comfortable",
  );
  // The chevron folds the question away so the canvas gets the room. The
  // pref key keeps its old name so a saved choice survives.
  const [questionHidden, setQuestionHidden] = useState<boolean>(
    () => localStorage.getItem(scopeKey("nosey_scratchpad_focus")) === "1",
  );
  // No question text and nothing marked on it: there is no header body to show.
  const hasQuestion = questionText.trim().length > 0;
  // Where the full screen button returns to.
  const windowSizeRef = useRef<SizeState>(size === "full" ? "comfortable" : size);
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);
  const [customSize, setCustomSize] = useState<{ w: number; h: number } | null>(null);
  // Edge grips: the top grip first shrinks the
  // question text (it scrolls), then grows the modal; the bottom grip grows
  // or shrinks the modal. The modal is centered, so growing it extends both.
  const questionRef = useRef<HTMLDivElement>(null);
  const [questionMaxH, setQuestionMaxH] = useState<number | null>(null);
  const [annotating, setAnnotating] = useState(false);
  const [marks, setMarksState] = useState<QuestionMarks>(
    () => questionAnnotations.get(questionText) ?? { width: null, strokes: [] },
  );
  const annotations = marks.strokes;
  const [look, setLook] = useState<StrokeLook>({ c: DEFAULT_INK, w: DEFAULT_WIDTH });
  function setMarks(next: QuestionMarks) {
    setMarksState(next);
    questionAnnotations.set(questionText, next);
  }
  function setAnnotations(next: Stroke[]) {
    // Cleared and not annotating: the text goes back to reflowing freely.
    setMarks({ width: next.length === 0 && !annotating ? null : marks.width, strokes: next });
  }
  function toggleAnnotating() {
    const next = !annotating;
    setAnnotating(next);
    if (!next && annotations.length === 0) setMarks({ width: null, strokes: [] });
  }
  const edgeStartRef = useRef<{ w: number; h: number; q: number; c: number } | null>(null);

  function handleEdgeDrag(edge: "top" | "bottom", phase: "start" | "move" | "end", dy: number) {
    if (phase === "start") {
      const card = cardRef.current?.getBoundingClientRect();
      if (!card) return;
      const canvasBox = cardRef.current?.querySelector(".scratchpad-canvas-container");
      edgeStartRef.current = {
        w: card.width,
        h: card.height,
        q: questionRef.current?.clientHeight ?? 0,
        c: canvasBox?.clientHeight ?? CANVAS_MIN_HEIGHT,
      };
      return;
    }
    const start = edgeStartRef.current;
    if (!start) return;
    if (phase === "end") edgeStartRef.current = null;
    // The pad never leaves the screen and the drawing area never shrinks below
    // CANVAS_MIN_HEIGHT, however far a grip is dragged.
    const maxH = window.innerHeight * MODAL_MAX_VIEWPORT;
    const minH = Math.max(280, start.h - Math.max(0, start.c - CANVAS_MIN_HEIGHT));
    const clampH = (h: number) => Math.min(maxH, Math.max(minH, h));
    // Full screen stays full screen: the grips only trade space between the
    // question and the drawing area, never resize the pad itself.
    const isFull = size === "full" && !customSize;
    if (edge === "bottom") {
      if (isFull) {
        setQuestionMaxH(Math.max(QUESTION_MIN_HEIGHT, start.q - Math.min(dy, Math.max(0, start.c - CANVAS_MIN_HEIGHT))));
        return;
      }
      setCustomSize({ w: start.w, h: clampH(start.h + dy) });
      return;
    }
    // Top grip: dragging up (dy < 0) asks for -dy more pixels of canvas.
    const want = -dy;
    if (want <= 0) {
      // Dragging down gives the question room, but only what the canvas can
      // spare above its minimum.
      setQuestionMaxH(start.q + Math.min(-want, Math.max(0, start.c - CANVAS_MIN_HEIGHT)));
      return;
    }
    const fromQuestion = Math.min(want, Math.max(0, start.q - QUESTION_MIN_HEIGHT));
    setQuestionMaxH(start.q - fromQuestion);
    if (want > fromQuestion && !isFull) setCustomSize({ w: start.w, h: clampH(start.h + (want - fromQuestion)) });
  }
  // The question runs through KaTeX, which is not cheap. Without this it would
  // re-typeset on every stroke, since a stroke updates the parent's state.
  const questionNode = useMemo(() => <MarkdownContent content={questionText} />, [questionText]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Escape while typing to Kojo must not throw away the whole pad view.
      if (e.key !== "Escape" || (e.target instanceof Element && e.target.closest(".scratchpad-help"))) return;
      onClose();
    }
    window.addEventListener("keydown", onKey);
    // Body scroll lock while the modal is open.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  function toggleQuestion() {
    const next = !questionHidden;
    setQuestionHidden(next);
    if (next) setAnnotating(false);
    try {
      localStorage.setItem(scopeKey("nosey_scratchpad_focus"), next ? "1" : "0");
    } catch {
      /* storage blocked: the choice just does not persist */
    }
  }

  const isFullScreen = size === "full" && !customSize;
  function toggleFullScreen() {
    changeSize(isFullScreen ? windowSizeRef.current : "full");
  }

  function changeSize(next: SizeState) {
    if (next !== "full") windowSizeRef.current = next;
    setSize(next);
    setCustomSize(null);
    localStorage.setItem(scopeKey("nosey_scratchpad_size"), next);
  }

  // Pointer-driven drag-resize handle, so it works with a stylus, not just a
  // mouse (CSS `resize` needs a mouse-drag on a corner grip and does nothing
  // on iPadOS, which is this feature's primary audience).
  function handleResizeStart(e: React.PointerEvent) {
    const card = cardRef.current;
    if (!card) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const rect = card.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, startW: rect.width, startH: rect.height };
  }
  function handleResizeMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const w = Math.min(window.innerWidth * MODAL_MAX_VIEWPORT, Math.max(360, drag.startW + (e.clientX - drag.startX)));
    const h = Math.min(window.innerHeight * MODAL_MAX_VIEWPORT, Math.max(280, drag.startH + (e.clientY - drag.startY)));
    setCustomSize({ w, h });
  }
  function handleResizeEnd() {
    dragRef.current = null;
  }

  // With Kojo open the pad fills whatever the chat leaves, so saved sizes wait.
  const sizeStyle = customSize && !showHelp ? { width: `${customSize.w}px`, height: `${customSize.h}px` } : undefined;
  const sizeClass = customSize ? "" : `scratchpad-modal--${size}`;

  return (
    <div
      className={`modal-backdrop scratchpad-backdrop${showHelp ? " scratchpad-backdrop--help" : ""}`}
      onMouseDown={onClose}
    >
      {showHelp ? (
        <aside className="scratchpad-help" onMouseDown={(e) => e.stopPropagation()}>
          {help}
        </aside>
      ) : null}
      <div
        ref={cardRef}
        className={`modal-card scratchpad-modal ${sizeClass}${questionHidden || !hasQuestion ? " scratchpad-modal--no-question" : ""}`}
        style={sizeStyle}
        role="dialog"
        aria-modal="true"
        aria-label="Scratch pad"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="scratchpad-header">
          <div className="scratchpad-header-main">
            <div className="scratchpad-header-title">
              <span className="eyebrow">
                <PencilIcon size={13} /> Scratch pad
              </span>
              {hasQuestion ? (
                <button
                  type="button"
                  className="scratchpad-question-toggle"
                  onClick={toggleQuestion}
                  aria-expanded={!questionHidden}
                  aria-label={questionHidden ? "Show the question" : "Hide the question"}
                  title={questionHidden ? "Show the question" : "Hide the question"}
                >
                  Question
                  {questionHidden ? <ChevronDownIcon size={14} /> : <ChevronUpIcon size={14} />}
                </button>
              ) : null}
            </div>
            {hasQuestion && !questionHidden ? (
              <>
                <div
                  ref={questionRef}
                  className={`scratchpad-question-text${annotating ? " is-annotating" : ""}`}
                  style={questionMaxH != null && !annotating ? { maxHeight: `${questionMaxH}px`, overflowY: "auto" } : undefined}
                >
                  <QuestionAnnotator
                    questionKey={questionText}
                    content={questionNode}
                    active={annotating}
                    look={look}
                    strokes={annotations}
                    width={marks.width}
                    onLock={(width) => setMarks({ width, strokes: annotations })}
                    onStrokesChange={setAnnotations}
                  />
                </div>
                <div className="scratchpad-annotate-bar">
                  <button
                    type="button"
                    className={annotating ? "is-active" : ""}
                    onClick={toggleAnnotating}
                    aria-pressed={annotating}
                    title="Mark up the question with the pen or highlighter picked below"
                  >
                    <Highlighter size={13} /> {annotating ? "Done annotating" : "Annotate question"}
                  </button>
                  {annotations.length > 0 ? (
                    <>
                      <button type="button" onClick={() => setAnnotations(annotations.slice(0, -1))} title="Undo last mark">
                        <UndoIcon size={13} /> Undo
                      </button>
                      <button type="button" onClick={() => setAnnotations([])} title="Clear all marks on the question">
                        <TrashIcon size={13} /> Clear
                      </button>
                    </>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
          <div className="scratchpad-header-actions">
            {help != null ? (
              <Button
                type="button"
                variant="secondary"
                className="scratchpad-help-toggle"
                onClick={() => setHelpOpen((open) => !open)}
                aria-expanded={showHelp}
              >
                <KojoMascot state="idle" />
                {showHelp ? "Hide Kojo" : "Ask Kojo"}
              </Button>
            ) : null}
            {/* Beside Kojo the pad fills what is left, so full screen would do nothing. */}
            {showHelp ? null : (
              <button
                type="button"
                className="scratchpad-minimize"
                onClick={toggleFullScreen}
                aria-pressed={isFullScreen}
                aria-label={isFullScreen ? "Exit full screen" : "Full screen"}
                title={isFullScreen ? "Exit full screen" : "Full screen"}
              >
                {isFullScreen ? <RestoreIcon size={16} /> : <MaximizeIcon size={16} />}
              </button>
            )}
            <button type="button" className="scratchpad-minimize" onClick={onClose} aria-label="Minimize scratch pad">
              <CloseIcon size={18} />
            </button>
          </div>
        </div>

        {(() => {
          const paperPicker = showTyping ? null : (
            <div className="scratchpad-paper-picker" role="group" aria-label="Paper style">
              {(["blank", "lined", "graph"] as PaperStyle[]).map((style) => (
                <button
                  key={style}
                  type="button"
                  className={paperStyle === style ? "is-active" : ""}
                  onClick={() => onPaperStyleChange(style)}
                >
                  {style === "blank" ? "Blank" : style === "lined" ? "Lined" : "Graph"}
                </button>
              ))}
            </div>
          );
          if (!typing) return paperPicker;
          return (
            <div className="scratchpad-mode-row">
              <div className="scratchpad-mode-switch" role="group" aria-label="Answer with">
                <button type="button" className={tab === "type" ? "is-active" : ""} aria-pressed={tab === "type"} onClick={() => setTab("type")}>
                  {typing.mode === "code" ? "Code" : "Type"}
                </button>
                <button type="button" className={tab === "draw" ? "is-active" : ""} aria-pressed={tab === "draw"} onClick={() => setTab("draw")}>
                  Draw
                </button>
              </div>
              {paperPicker}
            </div>
          );
        })()}

        {showTyping ? (
          <PracticeTypePanel mode={typing.mode} language={typing.language} value={typing.value} onChange={typing.onChange} />
        ) : (
          <CanvasSurface
            strokes={data.strokes}
            onStrokesChange={(strokes) => onChange({ version: 1, strokes })}
            paperStyle={paperStyle}
            onEdgeDrag={handleEdgeDrag}
            onLookChange={setLook}
          />
        )}

        <div
          className="scratchpad-resize-handle"
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

// ── Inline board: the canvas on the page itself, for the design interview ───

export function ScratchPadBoard({
  data,
  onChange,
  paperStyle = "graph",
}: {
  data: ScratchPadData;
  onChange: (data: ScratchPadData) => void;
  paperStyle?: PaperStyle;
}) {
  return (
    <div className="scratchpad-board">
      <CanvasSurface
        strokes={data.strokes}
        onStrokesChange={(strokes) => onChange({ version: 1, strokes })}
        paperStyle={paperStyle}
      />
    </div>
  );
}

// ── Trigger button, shown inline in the question card ───────────────────────

type ScratchPadTriggerProps = {
  /** Chat shown beside the canvas, behind an "Ask Kojo" toggle. */
  help?: ReactNode;
  questionText: string;
  data: ScratchPadData;
  onChange: (data: ScratchPadData) => void;
  paperStyle: PaperStyle;
  onPaperStyleChange: (style: PaperStyle) => void;
};

export function ScratchPadTrigger({ questionText, data, onChange, paperStyle, onPaperStyleChange, help }: ScratchPadTriggerProps) {
  const [open, setOpen] = useState(false);
  const hasWork = !isScratchPadEmpty(data);

  return (
    <>
      <button type="button" className="scratchpad-open-btn" onClick={() => setOpen(true)}>
        <PencilIcon size={14} />
        {hasWork ? "Continue your scratch work" : "Show your work"}
      </button>
      {/* Portaled so host page rules (e.g. .review-detail div on Results) cannot restyle the modal. */}
      {open
        ? createPortal(
            <ScratchPadModal
              questionText={questionText}
              data={data}
              onChange={onChange}
              paperStyle={paperStyle}
              onPaperStyleChange={onPaperStyleChange}
              onClose={() => setOpen(false)}
              help={help}
            />,
            document.body,
          )
        : null}
    </>
  );
}
