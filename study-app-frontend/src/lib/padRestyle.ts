/**
 * The look of selected scratch pad ink: what the size sliders and swatches
 * show for it, and what changing them does. Pen and highlighter strokes are
 * always kept apart, since a sensible size for one is absurd for the other.
 * Pure functions; ScratchPad.tsx owns the strokes and the history.
 */

export type LookStroke = { c?: string; w?: number; h?: 1 };

/** What a stroke with no saved width or colour is drawn with. */
export type LookDefaults = { ink: string; penWidth: number; hlWidth: number };

export type PadRestyle = { c?: string; w?: number; hlC?: string; hlW?: number };

/** `width` is the average when the strokes differ (`mixed`); `color` is null when they do. */
export type PadInkLook = { width: number; mixed: boolean; color: string | null };
export type PadSelectionLook = { pen: PadInkLook | null; hl: PadInkLook | null };

function lookOf(strokes: LookStroke[], width: number, color: string | null): PadInkLook | null {
  if (strokes.length === 0) return null;
  const widths = strokes.map((s) => s.w ?? width);
  const colors = new Set(strokes.map((s) => (s.c ?? color)?.toLowerCase() ?? null));
  return {
    width: Math.round((widths.reduce((sum, w) => sum + w, 0) / widths.length) * 10) / 10,
    mixed: widths.some((w) => w !== widths[0]),
    color: colors.size === 1 ? [...colors][0] : null,
  };
}

export function selectionLook(strokes: LookStroke[], defaults: LookDefaults): PadSelectionLook | null {
  if (strokes.length === 0) return null;
  return {
    pen: lookOf(strokes.filter((s) => !s.h), defaults.penWidth, defaults.ink),
    hl: lookOf(strokes.filter((s) => s.h), defaults.hlWidth, null),
  };
}

/** Same order and length as `strokes`. A default value is left off, as the pen itself does. */
export function restyleStrokes<S extends LookStroke>(strokes: S[], look: PadRestyle, defaults: LookDefaults): S[] {
  return strokes.map((stroke) => {
    const color = stroke.h ? look.hlC : look.c;
    const width = stroke.h ? look.hlW : look.w;
    if (color === undefined && width === undefined) return stroke;
    const next = { ...stroke };
    if (color !== undefined) {
      if (!stroke.h && color === defaults.ink) delete next.c;
      else next.c = color;
    }
    if (width !== undefined) {
      if (width === (stroke.h ? defaults.hlWidth : defaults.penWidth)) delete next.w;
      else next.w = width;
    }
    return next;
  });
}
