import { BoxSelect, Clipboard, ClipboardPaste, Eraser, Hand, Highlighter, ImageDown, LassoSelect, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronDownIcon, ChevronRightIcon, CopyIcon, FitIcon, MathIcon, PencilIcon, PlusIcon, ShapesIcon, TrashIcon, UndoIcon } from "../icons";
import { scopeKey } from "../lib/api";
import type { PadInkLook, PadRestyle, PadSelectionLook } from "../lib/padRestyle";
import type { ShapeId } from "../lib/padShapes";
import { PadShapeTray } from "./PadShapeTray";
import { Button } from "./Button";
import { ToggleSwitch } from "./ToggleSwitch";
import "../styles/components/pad-rail.css";

export type PadTool = "pen" | "highlight" | "erase" | "select" | "shapes";
export type PadSelectMode = "lasso" | "box";
export type PadEraseMode = "stroke" | "precise" | "highlight";
export type PadPreset = { color: string; width: number };
export type PadPresetKind = "pen" | "highlight";

/** The tools, for menus that offer them away from the rail. */
export const PAD_TOOLS = [
  { id: "pen", label: "Pen", icon: PencilIcon },
  { id: "highlight", label: "Highlighter", icon: Highlighter },
  { id: "erase", label: "Eraser", icon: Eraser },
  { id: "shapes", label: "Shapes", icon: ShapesIcon },
  { id: "select", label: "Select", icon: LassoSelect },
] as const satisfies readonly { id: PadTool; label: string; icon: unknown }[];

/** The pen colours: a row each of strong, soft and pale, plus neutrals. Saved choices from the old five stay valid. */
export const PAD_PEN_COLORS = [
  "#26301f", "#c62828", "#ef6c00", "#f9a825", "#2e7d32", "#00838f", "#1d4ed8", "#7b1fa2",
  "#6d7a62", "#e57373", "#ffb74d", "#fff176", "#81c784", "#4dd0e1", "#64b5f6", "#ba68c8",
  "#ffffff", "#8d6e63", "#a1887f", "#ffccbc", "#c5e1a5", "#b2ebf2", "#bbdefb", "#e1bee7",
];
export const PAD_HIGHLIGHT_COLORS = ["#ffe14d", "#7fe38a", "#ff9ecb", "#7cc7ff", "#ffb86b", "#c9a7ff", "#8fe8e0", "#e0e0e0"];
export const PAD_MAX_PRESETS = 6;

export type PadRailPrefs = {
  color: string;
  width: number;
  hlColor: string;
  hlWidth: number;
  eraseMode: PadEraseMode;
  eraserPx: number;
  straighten: boolean;
  penPresets: PadPreset[];
  hlPresets: PadPreset[];
};

export type PadRailLimits = {
  penWidth: [number, number];
  hlWidth: [number, number];
  eraser: [number, number];
  zoom: [number, number];
};

export type PadStyleActions = {
  /** Changes the selected ink, never the pen in hand. */
  restyle: (look: PadRestyle) => void;
  /** A size drag has ended: the next one is its own undo step. */
  endRestyle: () => void;
};

export type PadRailActions = PadStyleActions & {
  chooseTool: (tool: PadTool, mode?: PadSelectMode) => void;
  chooseShape: (id: ShapeId) => void;
  setLabelText: (text: string) => void;
  setColor: (color: string) => void;
  setWidth: (width: number) => void;
  setHlColor: (color: string) => void;
  setHlWidth: (width: number) => void;
  setEraseMode: (mode: PadEraseMode) => void;
  setEraserPx: (px: number) => void;
  setStraighten: (on: boolean) => void;
  savePreset: (kind: PadPresetKind) => void;
  applyPreset: (kind: PadPresetKind, index: number) => void;
  deletePreset: (kind: PadPresetKind, index: number) => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;
  paste: () => void;
  copy: () => void;
  copyPicture: () => void;
  calculate: () => void;
  duplicate: () => void;
  deleteSelection: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  fit: () => void;
  toggleFinger: () => void;
};

/** How far a swipe carries the tools from in place to off the edge. */
const SWIPE_PX = 80;
const HIDDEN_KEY = "nosey_scratchpad_tools_hidden";

function loadHidden() {
  try {
    return localStorage.getItem(scopeKey(HIDDEN_KEY)) === "1";
  } catch {
    return false;
  }
}

type Props = {
  layout: "side" | "bottom";
  tool: PadTool;
  shapeId: ShapeId;
  labelText: string;
  selectMode: PadSelectMode;
  prefs: PadRailPrefs;
  limits: PadRailLimits;
  selection: PadSelectionLook | null;
  calcActive: boolean;
  calcBusy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canClear: boolean;
  zoom: number;
  allowFingerDraw: boolean;
  actions: PadRailActions;
};

function seekStyle(value: number, [min, max]: [number, number]): CSSProperties {
  return { "--seek-pct": `${((value - min) / (max - min)) * 100}%` } as CSSProperties;
}

function SizeSlider({ label, value, range, step, onChange, onEnd, unit, mixed }: { label: string; value: number; range: [number, number]; step: number; onChange: (v: number) => void; onEnd?: () => void; unit?: string; mixed?: boolean }) {
  const shown = mixed ? "Mixed" : `${Number.isInteger(value) ? value : value.toFixed(1)}${unit ?? ""}`;
  return (
    <div className="pad-field">
      <div className="pad-field-head">
        <span className="pad-field-label">{label}</span>
        <span className="pad-field-value">{shown}</span>
      </div>
      <input
        className="lm-dock-seek pad-slider"
        type="range"
        min={range[0]}
        max={range[1]}
        step={step}
        value={value}
        style={seekStyle(value, range)}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onEnd}
        onBlur={onEnd}
        aria-label={label}
        aria-valuetext={shown}
      />
    </div>
  );
}

function ColorGrid({ label, colors, value, onPick, square, bare }: { label: string; colors: string[]; value: string; onPick: (c: string) => void; square?: boolean; bare?: boolean }) {
  return (
    <div className="pad-field">
      {bare ? null : <span className="pad-field-label">Colour</span>}
      <div className={`pad-colors${square ? " pad-colors--square" : ""}`} role="group" aria-label={label}>
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            className={`pad-color${value.toLowerCase() === color ? " is-active" : ""}`}
            style={{ background: color }}
            aria-label={color}
            aria-pressed={value.toLowerCase() === color}
            onClick={() => onPick(color)}
          />
        ))}
      </div>
    </div>
  );
}

function Presets({ kind, presets, actions }: { kind: PadPresetKind; presets: PadPreset[]; actions: PadRailActions }) {
  return (
    <div className="pad-field">
      <span className="pad-field-label">Presets</span>
      <div className="pad-presets">
        {presets.map((preset, i) => {
          const dot = Math.min(24, 6 + preset.width * (kind === "highlight" ? 0.8 : 2));
          return (
            <span key={`${preset.color}-${preset.width}-${i}`} className="pad-preset-wrap">
              <button type="button" className="pad-preset" aria-label={`Use preset ${i + 1}`} onClick={() => actions.applyPreset(kind, i)}>
                <span style={{ width: dot, height: dot, background: preset.color, borderRadius: kind === "highlight" ? 4 : "50%" }} />
              </button>
              <button type="button" className="pad-preset-remove" aria-label={`Remove preset ${i + 1}`} onClick={() => actions.deletePreset(kind, i)}>
                &times;
              </button>
            </span>
          );
        })}
        {presets.length < PAD_MAX_PRESETS ? (
          <button type="button" className="pad-preset pad-preset--add" aria-label="Save these settings as a preset" title="Save as preset" onClick={() => actions.savePreset(kind)}>
            <PlusIcon size={16} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function RailButton({ label, active, disabled, onClick, children, flip }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode; flip?: boolean }) {
  return (
    <button
      type="button"
      className={`pad-rail-btn${active ? " is-active" : ""}${flip ? " is-flipped" : ""}`}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * The scratch pad's tools: a rail of tool buttons (right edge of the pad, or a
 * dock along its bottom when the pad is small) and the options panel of the
 * tool in hand. Tapping the active tool folds the panel away. Purely
 * presentational: ScratchPad.tsx owns the state and passes the handlers.
 */
export function PadToolRail({ layout, tool, shapeId, labelText, selectMode, prefs, limits, selection, calcActive, calcBusy, canUndo, canRedo, canClear, zoom, allowFingerDraw, actions }: Props) {
  const [open, setOpen] = useState(layout === "side");
  // Tools put away, so a palm on the page cannot hit Clear. The tool in hand keeps working.
  const [hidden, setHidden] = useState(loadHidden);
  const rootRef = useRef<HTMLDivElement>(null);

  const railRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<{ id: number; x: number; y: number; from: number; out: number; v: number; at: number; active: boolean } | null>(null);
  const swipedRef = useRef(false);

  // Put away, the tools stay mounted (they slide back) but nothing can reach them.
  useEffect(() => {
    railRef.current?.toggleAttribute("inert", hidden);
  }, [hidden]);

  function putAway(next: boolean) {
    // --pad-out is 0 in place, 1 off the edge. A swipe may have left it in between.
    rootRef.current?.style.setProperty("--pad-out", next ? "1" : "0");
    setHidden(next);
    try {
      localStorage.setItem(scopeKey(HIDDEN_KEY), next ? "1" : "0");
    } catch {
      /* storage blocked: the choice just does not persist */
    }
  }

  // A small pad starts with the panel folded so it never covers the page;
  // leaving the small layout (a window resize) opens it again.
  const lastLayout = useRef(layout);
  useEffect(() => {
    if (lastLayout.current !== layout) {
      lastLayout.current = layout;
      setOpen(layout === "side");
    }
  }, [layout]);

  // On a small pad the panel covers the page, so starting to draw folds it away.
  useEffect(() => {
    const root = rootRef.current;
    const stage = root?.parentElement;
    if (!open || layout !== "bottom" || !root || !stage) return;
    const fold = (e: PointerEvent) => {
      if (!root.contains(e.target as Element)) setOpen(false);
    };
    stage.addEventListener("pointerdown", fold);
    return () => stage.removeEventListener("pointerdown", fold);
  }, [open, layout]);

  // Swipe the tools off the edge they sit on, or back in from the grip there.
  const swipe = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      swipedRef.current = false;
      const from = hidden ? 1 : 0;
      swipeRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from, out: from, v: 0, at: e.timeStamp, active: false };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const s = swipeRef.current;
      const root = rootRef.current;
      if (!s || !root || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      const [along, across] = layout === "side" ? [dx, dy] : [dy, dx];
      if (!s.active) {
        const toward = s.from ? -along : along;
        if (toward < 8 || Math.abs(across) > toward) return;
        s.active = true;
        swipedRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        root.classList.add("is-swiping");
      }
      const out = Math.min(1, Math.max(0, s.from + along / SWIPE_PX));
      s.v = (out - s.out) / Math.max(1, e.timeStamp - s.at);
      s.out = out;
      s.at = e.timeStamp;
      root.style.setProperty("--pad-out", String(out));
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => endSwipe(e, false),
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => endSwipe(e, true),
    // The press that began a swipe must not also press the tool under it.
    onClickCapture: (e: { stopPropagation: () => void }) => {
      if (!swipedRef.current) return;
      swipedRef.current = false;
      e.stopPropagation();
    },
  };

  function endSwipe(e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const s = swipeRef.current;
    if (!s || s.id !== e.pointerId) return;
    swipeRef.current = null;
    rootRef.current?.classList.remove("is-swiping");
    if (!s.active) return;
    // A flick decides by its direction, a slow drag by where it was let go.
    const flick = Math.abs(s.v) > 0.004 && e.timeStamp - s.at < 80;
    putAway(cancelled ? s.from === 1 : flick ? s.v > 0 : s.out > 0.5);
  }

  function pickTool(next: PadTool, mode?: PadSelectMode) {
    const same = tool === next && (next !== "select" || mode === undefined || mode === selectMode);
    if (same) {
      setOpen((v) => !v);
      return;
    }
    actions.chooseTool(next, mode);
    setOpen(true);
  }

  const inkTool = tool === "pen" || tool === "highlight";
  const side = layout === "side";
  const ToggleIcon = side ? ChevronRightIcon : ChevronDownIcon;
  const SelectIcon = selectMode === "box" ? BoxSelect : LassoSelect;

  return (
    <div
      ref={rootRef}
      className={`pad-rail-root pad-rail-root--${layout}${hidden ? " is-hidden" : ""}`}
      style={{ "--pad-out": hidden ? 1 : 0 } as CSSProperties}
    >
      <button
        type="button"
        className="pad-rail-toggle"
        aria-expanded={!hidden}
        aria-label={hidden ? "Show tools" : "Hide tools"}
        title={hidden ? "Show tools" : "Hide tools"}
        onClick={() => putAway(!hidden)}
      >
        <ToggleIcon size={20} />
      </button>
      {open ? (
        <section className="pad-panel" aria-label="Tool options" aria-hidden={hidden || undefined}>
          <div className="pad-panel-body">
            {inkTool ? (
              <>
                <div className="pad-tabs" role="group" aria-label="Pen or highlighter">
                  <button type="button" className={tool === "pen" ? "is-active" : ""} aria-pressed={tool === "pen"} onClick={() => actions.chooseTool("pen")}>
                    <PencilIcon size={16} /> Pen
                  </button>
                  <button type="button" className={tool === "highlight" ? "is-active" : ""} aria-pressed={tool === "highlight"} onClick={() => actions.chooseTool("highlight")}>
                    <Highlighter size={16} /> Highlighter
                  </button>
                </div>
                <InkOptions kind={tool === "pen" ? "pen" : "highlight"} prefs={prefs} limits={limits} actions={actions} />
              </>
            ) : null}
            {tool === "shapes" ? (
              <>
                <PadShapeTray value={shapeId} onPick={actions.chooseShape} />
                {shapeId === "text" ? (
                  <div className="pad-field">
                    <label className="pad-field-label" htmlFor="pad-label-text">Label</label>
                    <input
                      id="pad-label-text"
                      className="input"
                      type="text"
                      maxLength={80}
                      value={labelText}
                      placeholder="Type it, then tap the page"
                      onChange={(e) => actions.setLabelText(e.target.value)}
                    />
                  </div>
                ) : null}
                <SizeSlider label="Line size" value={prefs.width} range={limits.penWidth} step={0.2} onChange={actions.setWidth} />
                <ColorGrid label="Shape colour" colors={PAD_PEN_COLORS} value={prefs.color} onPick={actions.setColor} />
              </>
            ) : null}
            {tool === "erase" ? (
              <>
                <div className="pad-tabs pad-tabs--three" role="group" aria-label="Eraser type">
                  {(
                    [
                      ["stroke", "Stroke", "Removes a whole stroke you touch"],
                      ["precise", "Precise", "Removes only the part under the eraser"],
                      ["highlight", "Highlights", "Only removes highlighter, never writing"],
                    ] as [PadEraseMode, string, string][]
                  ).map(([mode, label, hint]) => (
                    <button key={mode} type="button" className={prefs.eraseMode === mode ? "is-active" : ""} aria-pressed={prefs.eraseMode === mode} title={hint} onClick={() => actions.setEraseMode(mode)}>
                      {label}
                    </button>
                  ))}
                </div>
                <SizeSlider label="Size" value={prefs.eraserPx} range={limits.eraser} step={1} unit="px" onChange={actions.setEraserPx} />
                <div className="pad-preview" aria-hidden="true">
                  <span className="pad-preview-eraser" style={{ width: prefs.eraserPx, height: prefs.eraserPx }} />
                </div>
              </>
            ) : null}
            {tool === "select" ? (
              <>
                <div className="pad-tabs" role="group" aria-label="Selection type">
                  <button type="button" className={selectMode === "lasso" ? "is-active" : ""} aria-pressed={selectMode === "lasso"} title="Draw around the writing" onClick={() => actions.chooseTool("select", "lasso")}>
                    <LassoSelect size={16} /> Lasso
                  </button>
                  <button type="button" className={selectMode === "box" ? "is-active" : ""} aria-pressed={selectMode === "box"} title="Drag a rectangle" onClick={() => actions.chooseTool("select", "box")}>
                    <BoxSelect size={16} /> Box
                  </button>
                </div>
                <div className="pad-actions">
                  <Button variant="secondary" icon={<ClipboardPaste size={16} />} onClick={actions.paste} title="Paste a picture or copied ink (Ctrl+V)">
                    Paste
                  </Button>
                  {selection ? (
                    <>
                      <Button variant="secondary" icon={<Clipboard size={16} />} onClick={actions.copy} title="Copy (Ctrl+C)">
                        Copy
                      </Button>
                      <Button variant="secondary" icon={<ImageDown size={16} />} onClick={actions.copyPicture} title="Copy as a picture, to paste anywhere">
                        Copy as picture
                      </Button>
                      <Button variant="secondary" icon={<CopyIcon size={16} />} onClick={actions.duplicate} title="Duplicate">
                        Duplicate
                      </Button>
                      <Button variant={calcActive ? "primary" : "secondary"} icon={<MathIcon size={16} />} disabled={calcBusy} onClick={actions.calculate} title="Work out the circled math">
                        Work out math
                      </Button>
                      <Button variant="danger-outline" icon={<TrashIcon size={16} />} onClick={actions.deleteSelection} title="Delete selection (Del)">
                        Delete
                      </Button>
                    </>
                  ) : null}
                </div>
                {selection ? (
                  <>
                    <p className="pad-section-title">Restyle selection</p>
                    <SelectionStyle look={selection} limits={limits} actions={actions} />
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Swipe only: a palm resting here must not bring the tools back. */}
      <div className="pad-rail-grip" aria-hidden="true" {...swipe} />
      <div ref={railRef} className="pad-rail" role="toolbar" aria-label="Scratch pad tools" aria-hidden={hidden || undefined} {...swipe}>
        <RailButton label="Pen" active={inkTool && tool === "pen"} onClick={() => pickTool("pen")}>
          <PencilIcon size={22} />
        </RailButton>
        <RailButton label="Highlighter" active={tool === "highlight"} onClick={() => pickTool("highlight")}>
          <Highlighter size={22} />
        </RailButton>
        <RailButton label="Eraser" active={tool === "erase"} onClick={() => pickTool("erase")}>
          <Eraser size={22} />
        </RailButton>
        <RailButton label="Shapes" active={tool === "shapes"} onClick={() => pickTool("shapes")}>
          <ShapesIcon size={22} />
        </RailButton>
        <RailButton label="Select" active={tool === "select"} onClick={() => pickTool("select")}>
          <SelectIcon size={22} />
        </RailButton>
        <span className="pad-rail-sep" aria-hidden="true" />
        <RailButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={actions.undo}>
          <UndoIcon size={22} />
        </RailButton>
        <RailButton label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={actions.redo} flip>
          <UndoIcon size={22} />
        </RailButton>
        <span className="pad-rail-grow" aria-hidden="true" />
        <RailButton label="Clear the page" disabled={!canClear} onClick={actions.clear}>
          <TrashIcon size={22} />
        </RailButton>
      </div>

      <div className="pad-view" role="group" aria-label="View">
        <div className="pad-zoom" role="group" aria-label="Zoom">
          <button type="button" className="pad-view-btn" onClick={actions.zoomOut} disabled={zoom <= limits.zoom[0]} aria-label="Zoom out" title="Zoom out (Ctrl+-)">
            <ZoomOut size={16} />
          </button>
          <button type="button" className="pad-zoom-label" onClick={actions.zoomReset} aria-label="Reset zoom to 100%" title="Reset zoom (Ctrl+0)">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" className="pad-view-btn" onClick={actions.zoomIn} disabled={zoom >= limits.zoom[1]} aria-label="Zoom in" title="Zoom in (Ctrl++)">
            <ZoomIn size={16} />
          </button>
          <button type="button" className="pad-view-btn" onClick={actions.fit} aria-label="Fit to your writing" title="Fit to your writing (Shift+1)">
            <FitIcon size={16} />
          </button>
        </div>
        <button
          type="button"
          className={`pad-finger${allowFingerDraw ? " is-active" : ""}`}
          onClick={actions.toggleFinger}
          aria-pressed={allowFingerDraw}
          title={allowFingerDraw ? "Finger draws on the page" : "Finger moves the page, only a stylus draws"}
        >
          <Hand size={14} />
          {allowFingerDraw ? "Draw with finger" : "Finger scrolls"}
        </button>
      </div>
    </div>
  );
}

/** Size and colour of the selected ink: a set for its pen strokes, a set for its highlighter, whichever it has. */
export function SelectionStyle({ look, limits, actions, compact }: { look: PadSelectionLook; limits: PadRailLimits; actions: PadStyleActions; compact?: boolean }) {
  const slider = (label: string, ink: PadInkLook, range: [number, number], step: number, set: (width: number) => PadRestyle) => (
    <SizeSlider label={label} value={ink.width} mixed={ink.mixed} range={range} step={step} onChange={(w) => actions.restyle(set(w))} onEnd={actions.endRestyle} />
  );
  return (
    <>
      {look.pen ? (
        <>
          {slider("Pen size", look.pen, limits.penWidth, 0.2, (w) => ({ w }))}
          <ColorGrid label="Selected pen colour" colors={compact ? PAD_PEN_COLORS.slice(0, 8) : PAD_PEN_COLORS} value={look.pen.color ?? ""} onPick={(c) => actions.restyle({ c })} bare={compact} />
        </>
      ) : null}
      {look.hl ? (
        <>
          {slider("Highlighter size", look.hl, limits.hlWidth, 1, (hlW) => ({ hlW }))}
          <ColorGrid label="Selected highlighter colour" colors={PAD_HIGHLIGHT_COLORS} value={look.hl.color ?? ""} onPick={(hlC) => actions.restyle({ hlC })} square={!compact} bare={compact} />
        </>
      ) : null}
    </>
  );
}

function InkOptions({ kind, prefs, limits, actions }: { kind: PadPresetKind; prefs: PadRailPrefs; limits: PadRailLimits; actions: PadRailActions }) {
  const hl = kind === "highlight";
  const color = hl ? prefs.hlColor : prefs.color;
  const width = hl ? prefs.hlWidth : prefs.width;
  const range = hl ? limits.hlWidth : limits.penWidth;
  return (
    <>
      <div className="pad-preview" aria-hidden="true">
        <span className="pad-preview-line" style={{ height: Math.max(2, hl ? width : width * 1.4), background: color, opacity: hl ? 0.55 : 1, borderRadius: hl ? 3 : 99 }} />
      </div>
      <SizeSlider label="Size" value={width} range={range} step={hl ? 1 : 0.2} onChange={hl ? actions.setHlWidth : actions.setWidth} />
      <ColorGrid label={hl ? "Highlighter colour" : "Pen colour"} colors={hl ? PAD_HIGHLIGHT_COLORS : PAD_PEN_COLORS} value={color} onPick={hl ? actions.setHlColor : actions.setColor} square={hl} />
      <Presets kind={kind} presets={hl ? prefs.hlPresets : prefs.penPresets} actions={actions} />
      {!hl ? <ToggleSwitch checked={prefs.straighten} onClick={() => actions.setStraighten(!prefs.straighten)} label="Straighten lines" /> : null}
    </>
  );
}
