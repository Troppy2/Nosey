import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { PadSelectionLook } from "../lib/padRestyle";
import { PAD_TOOLS, SelectionStyle, type PadRailLimits, type PadStyleActions, type PadTool } from "./PadToolRail";
import "../styles/components/pad-context-menu.css";

const EDGE_PX = 8;
/** Room for the selection's handles between it and the menu. */
const GAP_PX = 16;
/** The menu never opens farther than this from the pen to keep the ink in view. */
const MAX_AWAY_PX = 140;

/** The menu's top: just under the ink, else just over it, so its size is seen changing. Failing both, at the pen. */
export function menuTop(y: number, height: number, viewport: number, ink?: { top: number; bottom: number }): number {
  const maxTop = viewport - height - EDGE_PX;
  if (ink) {
    const under = ink.bottom + GAP_PX;
    if (under <= maxTop && under - y <= MAX_AWAY_PX) return under;
    const over = ink.top - GAP_PX - height;
    if (over >= EDGE_PX && y - ink.top <= MAX_AWAY_PX) return over;
  }
  return Math.max(EDGE_PX, y <= maxTop ? y : Math.min(y - height, maxTop));
}

export type PadMenuActions = PadStyleActions & {
  copy: () => void;
  duplicate: () => void;
  calculate: () => void;
  deleteSelection: () => void;
  chooseTool: (tool: PadTool) => void;
  paste: () => void;
  undo: () => void;
  redo: () => void;
  fit: () => void;
  /** Escape, or a press elsewhere: `pressedAt` is that press's timestamp. */
  dismiss: (pressedAt?: number) => void;
};

type Props = {
  /** Where the pen or mouse was, in client px. */
  x: number;
  y: number;
  /** The selected ink's top and bottom edges, in client px. */
  ink?: { top: number; bottom: number };
  /** The selected ink's look, or null for the empty-page menu. */
  selection: PadSelectionLook | null;
  tool: PadTool;
  limits: PadRailLimits;
  canUndo: boolean;
  canRedo: boolean;
  actions: PadMenuActions;
};

/**
 * The scratch pad's right-click menu (mouse, or a stylus side button): actions
 * for the ink under it, or page actions on empty paper. Presentational, like
 * PadToolRail: ScratchPad.tsx decides what was hit and owns every action.
 */
export function PadContextMenu({ x, y, ink, selection, tool, limits, canUndo, canRedo, actions }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const dismissRef = useRef(actions.dismiss);
  dismissRef.current = actions.dismiss;

  // Placed once, where it opened: it must not move while the ink is restyled.
  const inkRef = useRef(ink);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const { offsetWidth: w, offsetHeight: h } = menu;
    const maxLeft = window.innerWidth - w - EDGE_PX;
    menu.style.left = `${Math.max(EDGE_PX, Math.min(x, maxLeft))}px`;
    menu.style.top = `${menuTop(y, h, window.innerHeight, inkRef.current)}px`;
    menu.focus({ preventScroll: true });
  }, [x, y]);

  useEffect(() => {
    const outside = (e: Event) => !(e.target instanceof Node && ref.current?.contains(e.target));
    const onPress = (e: PointerEvent) => {
      if (outside(e)) dismissRef.current(e.timeStamp);
    };
    const onWheel = (e: WheelEvent) => {
      if (outside(e)) dismissRef.current();
    };
    const onResize = () => dismissRef.current();
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Portaled: an embedded pad can be shorter than the menu and would clip it.
  return createPortal(
    <div
      ref={ref}
      className="pad-menu"
      role="dialog"
      aria-label={selection ? "Selected ink" : "Page"}
      tabIndex={-1}
      onContextMenu={(e) => e.preventDefault()}
    >
      {selection ? (
        <>
          <SelectionStyle look={selection} limits={limits} actions={actions} compact />
          <div className="pad-menu-list">
            <button type="button" onClick={actions.copy}>Copy</button>
            <button type="button" onClick={actions.duplicate}>Duplicate</button>
            {selection.pen ? <button type="button" onClick={actions.calculate}>Work out math</button> : null}
            <button type="button" className="is-danger" onClick={actions.deleteSelection}>Delete</button>
          </div>
        </>
      ) : (
        <>
          <div className="pad-menu-tools" role="group" aria-label="Tools">
            {PAD_TOOLS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`pad-rail-btn${tool === id ? " is-active" : ""}`}
                aria-label={label}
                aria-pressed={tool === id}
                title={label}
                onClick={() => actions.chooseTool(id)}
              >
                <Icon size={22} />
              </button>
            ))}
          </div>
          <div className="pad-menu-list">
            <button type="button" onClick={actions.paste}>Paste here</button>
            <button type="button" disabled={!canUndo} onClick={actions.undo}>Undo</button>
            <button type="button" disabled={!canRedo} onClick={actions.redo}>Redo</button>
            <button type="button" onClick={actions.fit}>Fit to your writing</button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
