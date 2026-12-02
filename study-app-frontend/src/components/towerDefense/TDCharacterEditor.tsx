import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeftIcon } from "../../icons";
import { ConfirmModal } from "../ConfirmModal";
import { TextInput } from "../Field";
import { PixelSprite, toneOf } from "../trails/rpg/PixelSprite";
import {
  CHAR_COLS,
  CHAR_ROWS,
  EMPTY,
  NAME_MAX,
  PALETTE,
  clampPin,
  fill,
  paint,
  problem,
  templates,
  type Grid,
  type PinName,
} from "../../lib/towerDefense/characters";
import { dressedLayers, registerDrawnSprite, type Piece } from "../../lib/towerDefense/dress";
import type { TDCharacterIn, TDPins } from "../../lib/types";

type Tool = "pencil" | "eraser" | "fill" | "pins";
type Snapshot = { grid: Grid; pins: TDPins };

const TOOLS: { key: Tool; label: string }[] = [
  { key: "pencil", label: "Pencil" },
  { key: "eraser", label: "Eraser" },
  { key: "fill", label: "Fill" },
  { key: "pins", label: "Pins" },
];

const PIN_LABEL: Record<PinName, string> = { head: "Hat", neck: "Neck", paw: "Paw" };
const PIN_ORDER: PinName[] = ["head", "neck", "paw"];

// The drawing area shows a margin around the 14 x 12 grid so pins can sit off it.
const VB_X = -2;
const VB_Y = -4;
const VB_W = CHAR_COLS + 5;
const VB_H = CHAR_ROWS + 5;
const UNDO_MAX = 60;

/** Draw a tower defense character on a 14 x 12 grid, place its Hat / Neck / Paw pins, save. */
export function TDCharacterEditor({
  title,
  initial,
  worn,
  countLabel,
  onSave,
  onCancel,
  onBack,
}: {
  title: string;
  /** The character being edited; null starts a new one from Kojo. */
  initial: TDCharacterIn | null;
  /** Pieces the player wears, for the preview. */
  worn: Piece[];
  countLabel: string;
  onSave: (body: TDCharacterIn) => Promise<void>;
  onCancel: () => void;
  onBack: () => void;
}) {
  const starts = useMemo(() => templates(), []);
  const [name, setName] = useState(initial?.name ?? "");
  const [grid, setGrid] = useState<Grid>(() => initial?.pixels ?? starts[0].grid);
  const [pins, setPins] = useState<TDPins>(() => initial?.pins ?? starts[0].pins);
  const [tool, setTool] = useState<Tool>("pencil");
  const [mirror, setMirror] = useState(false);
  const [color, setColor] = useState("k");
  const [activePin, setActivePin] = useState<PinName>("head");
  const [undo, setUndo] = useState<Snapshot[]>([]);
  const [saving, setSaving] = useState(false);
  const [discardAction, setDiscardAction] = useState<"cancel" | "back" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drawing = useRef(false);
  const startGrid = initial?.pixels ?? starts[0].grid;
  const startPins = initial?.pins ?? starts[0].pins;
  const dirty = name !== (initial?.name ?? "") || grid.some((row, y) => row !== startGrid[y])
    || PIN_ORDER.some((pin) => pins[pin][0] !== startPins[pin][0] || pins[pin][1] !== startPins[pin][1]);

  useEffect(() => {
    if (!dirty) return;
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  function requestExit(action: "cancel" | "back") {
    if (dirty) setDiscardAction(action);
    else if (action === "back") onBack();
    else onCancel();
  }

  const remember = useCallback(() => {
    setUndo((u) => [...u.slice(-(UNDO_MAX - 1)), { grid, pins }]);
  }, [grid, pins]);

  const stepBack = useCallback(() => {
    const last = undo[undo.length - 1];
    if (!last) return;
    setGrid(last.grid);
    setPins(last.pins);
    setUndo(undo.slice(0, -1));
  }, [undo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
        e.preventDefault();
        stepBack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepBack]);

  const cellAt = (e: ReactPointerEvent<SVGSVGElement>): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const x = Math.floor(VB_X + ((e.clientX - r.left) / r.width) * VB_W);
    const y = Math.floor(VB_Y + ((e.clientY - r.top) / r.height) * VB_H);
    return [x, y];
  };

  const apply = (x: number, y: number, first: boolean) => {
    if (tool === "pins") {
      if (!first) return;
      setPins((p) => ({ ...p, [activePin]: clampPin(x, y) }));
      setActivePin((cur) => PIN_ORDER[(PIN_ORDER.indexOf(cur) + 1) % PIN_ORDER.length]);
      return;
    }
    if (x < 0 || y < 0 || x >= CHAR_COLS || y >= CHAR_ROWS) return;
    if (tool === "fill") {
      if (first) setGrid((g) => fill(g, x, y, color));
      return;
    }
    setGrid((g) => paint(g, x, y, tool === "eraser" ? EMPTY : color, mirror));
  };

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const cell = cellAt(e);
    if (!cell) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    remember();
    apply(cell[0], cell[1], true);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return;
    const cell = cellAt(e);
    if (cell) apply(cell[0], cell[1], false);
  };
  const onUp = () => {
    drawing.current = false;
  };

  const preview = useMemo(() => {
    const key = registerDrawnSprite(0, grid);
    return { dressed: dressedLayers(key, pins, worn), bare: key };
  }, [grid, pins, worn]);

  const save = async () => {
    const why = problem(name, grid);
    setError(why);
    if (why) return;
    setSaving(true);
    try {
      await onSave({ name: name.trim().replace(/\s+/g, " "), pixels: grid, pins });
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "Could not save this character.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="td-gear-frame">
      <header className="ptf-hud-titlebar td-gear-titlebar">
        <h1>{title}</h1>
        <button type="button" className="ptf-hud-close td-gear-back" aria-label="Back to tower defense"
          title="Back to tower defense" onClick={() => requestExit("back")} disabled={saving}>
          <ArrowLeftIcon size={18} />
        </button>
      </header>
      <div className="td-editor">
        <div className="td-tools" role="toolbar" aria-label="Drawing tools">
          {TOOLS.map((t) => (
            <button key={t.key} type="button" className={`td-tool${tool === t.key ? " is-on" : ""}`}
              aria-pressed={tool === t.key} onClick={() => setTool(t.key)}>
              {t.label}
            </button>
          ))}
          <button type="button" className={`td-tool${mirror ? " is-on" : ""}`} aria-pressed={mirror}
            onClick={() => setMirror((m) => !m)}>
            Mirror
          </button>
          <button type="button" className="td-tool" onClick={stepBack} disabled={!undo.length}>
            Undo
          </button>
        </div>

        <div className="td-canvas-col">
          <svg ref={svgRef} className={`td-draw${tool === "pins" ? " is-pins" : ""}`}
            viewBox={`${VB_X} ${VB_Y} ${VB_W} ${VB_H}`} shapeRendering="crispEdges"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            role="img" aria-label="Drawing grid">
            <rect className="td-draw-margin" x={VB_X} y={VB_Y} width={VB_W} height={VB_H} />
            {grid.map((row, y) =>
              [...row].map((ch, x) => {
                const tone = toneOf(ch);
                return (
                  <rect key={`${x},${y}`} x={x} y={y} width={1} height={1}
                    className={tone ? `ptf-t-${tone}` : (x + y) % 2 ? "td-draw-cell" : "td-draw-cell td-draw-cell--alt"} />
                );
              }),
            )}
            {Array.from({ length: CHAR_COLS + 1 }, (_, x) => (
              <rect key={`vx${x}`} className="td-draw-line" x={x - 0.02} y={0} width={0.04} height={CHAR_ROWS} />
            ))}
            {Array.from({ length: CHAR_ROWS + 1 }, (_, y) => (
              <rect key={`hy${y}`} className="td-draw-line" x={0} y={y - 0.02} width={CHAR_COLS} height={0.04} />
            ))}
            {mirror ? <rect className="td-draw-mirror" x={CHAR_COLS / 2 - 0.05} y={0} width={0.1} height={CHAR_ROWS} /> : null}
            {PIN_ORDER.map((p) => (
              <g key={p} className={`td-pin${tool === "pins" && activePin === p ? " is-on" : ""}`}>
                <rect x={pins[p][0] + 0.1} y={pins[p][1] + 0.1} width={0.8} height={0.8} />
                <text x={pins[p][0] + 0.5} y={pins[p][1] - 0.2}>{PIN_LABEL[p]}</text>
              </g>
            ))}
          </svg>
          <p className="td-editor-hint">
            {tool === "pins"
              ? `Click where the ${PIN_LABEL[activePin].toLowerCase()} goes. Pins can sit off the grid.`
              : "Mirror draws both halves at once. Ctrl+Z undoes."}
          </p>
          {tool === "pins" ? (
            <div className="td-pin-pick" role="group" aria-label="Which pin">
              {PIN_ORDER.map((p) => (
                <button key={p} type="button" className={`td-tool td-tool--small${activePin === p ? " is-on" : ""}`}
                  aria-pressed={activePin === p} onClick={() => setActivePin(p)}>
                  {PIN_LABEL[p]}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="td-editor-side">
          <TextInput label="Name" value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} />
          <div>
            <span className="field-label">Colors</span>
            <div className="td-palette" role="radiogroup" aria-label="Color">
              {PALETTE.map((p) => (
                <button key={p.ch} type="button" role="radio" aria-checked={color === p.ch} title={p.name} aria-label={p.name}
                  className={`td-swatch${color === p.ch ? " is-on" : ""}`}
                  onClick={() => {
                    setColor(p.ch);
                    if (tool === "eraser" || tool === "pins") setTool("pencil");
                  }}>
                  <svg viewBox="0 0 1 1" aria-hidden="true"><rect width={1} height={1} className={`ptf-t-${toneOf(p.ch)}`} /></svg>
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">Start from</span>
            <div className="td-templates">
              {starts.map((t) => (
                <button key={t.key} type="button" className="td-template"
                  onClick={() => {
                    remember();
                    setGrid(t.grid);
                    setPins(t.pins);
                  }}>
                  {t.key === "blank" ? <span className="td-template-blank" /> : <PixelSprite name={t.key} px={2} />}
                  {t.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">Preview</span>
            <div className="td-preview ptf-box">
              <span className="ptf-bob"><PixelSprite name={preview.dressed} px={4} flip /></span>
              <PixelSprite name={preview.dressed} px={3} flip />
              <PixelSprite name={preview.bare} px={2} flip />
            </div>
          </div>
          {error ? <p className="td-bad" role="alert">{error}</p> : null}
          <div className="td-editor-acts">
            <button type="button" className="ptf-btn" onClick={() => void save()} disabled={saving}>{saving ? "Saving" : "Save character"}</button>
            <button type="button" className="ptf-btn ptf-btn--ghost" onClick={() => requestExit("cancel")} disabled={saving}>Cancel</button>
            <span className="muted small">{countLabel}</span>
          </div>
        </div>
      </div>
      {discardAction ? (
        <ConfirmModal title="Discard your drawing?" message="Your unsaved changes will be lost." confirmLabel="Discard" danger
          onConfirm={discardAction === "back" ? onBack : onCancel} onCancel={() => setDiscardAction(null)} />
      ) : null}
    </div>
  );
}
