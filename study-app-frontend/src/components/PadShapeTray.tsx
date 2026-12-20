import { useState } from "react";
import { SHAPES, SHAPE_GROUPS, shapeDef, shapePreview, type ShapeGroup, type ShapeId } from "../lib/padShapes";

const THUMB_W = 44;
const THUMB_H = 34;
const THUMB_PAD = 4;

function ShapeThumb({ id }: { id: ShapeId }) {
  const lines = shapePreview(id, THUMB_W - THUMB_PAD * 2, THUMB_H - THUMB_PAD * 2);
  return (
    <svg className="pad-shape-thumb" viewBox={`0 0 ${THUMB_W} ${THUMB_H}`} aria-hidden="true">
      {lines.map((pts, i) => (
        <polyline key={i} points={pts.map(([x, y]) => `${(x + THUMB_PAD).toFixed(1)},${(y + THUMB_PAD).toFixed(1)}`).join(" ")} />
      ))}
    </svg>
  );
}

/**
 * The shapes tray of the scratch pad: basic shapes, system design parts,
 * flowchart parts and notes. Picking a tile arms it; the pad then drops it
 * where you tap or drags it to size (ScratchPad.tsx). The shapes themselves
 * live in lib/padShapes.ts.
 */
export function PadShapeTray({ value, onPick }: { value: ShapeId; onPick: (id: ShapeId) => void }) {
  const [group, setGroup] = useState<ShapeGroup>(shapeDef(value).group);
  return (
    <>
      <div className="pad-shape-tabs" role="tablist" aria-label="Shape sets">
        {SHAPE_GROUPS.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={group === g.id} className={group === g.id ? "is-active" : ""} onClick={() => setGroup(g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      <div className="pad-shape-grid" role="group" aria-label="Shapes">
        {SHAPES.filter((s) => s.group === group).map((s) => (
          <button key={s.id} type="button" className={`pad-shape-tile${value === s.id ? " is-active" : ""}`} aria-pressed={value === s.id} onClick={() => onPick(s.id)}>
            <ShapeThumb id={s.id} />
            <span>{s.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
