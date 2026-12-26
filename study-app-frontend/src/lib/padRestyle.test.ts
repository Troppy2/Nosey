import { describe, expect, it } from "vitest";
import { restyleStrokes, selectionLook, type LookStroke } from "./padRestyle";

const defaults = { ink: "#26301f", penWidth: 2.4, hlWidth: 16 };
const pen: LookStroke = {};
const thick: LookStroke = { w: 6, c: "#c62828" };
const hl: LookStroke = { h: 1, c: "#ffe14d" };

describe("selected ink's look", () => {
  it("offers only the kinds of ink that are selected", () => {
    expect(selectionLook([], defaults)).toBeNull();
    expect(selectionLook([pen], defaults)).toEqual({ pen: { width: 2.4, mixed: false, color: "#26301f" }, hl: null });
    expect(selectionLook([hl], defaults)?.pen).toBeNull();
    expect(selectionLook([hl], defaults)?.hl).toEqual({ width: 16, mixed: false, color: "#ffe14d" });
  });

  it("says when sizes and colours differ", () => {
    expect(selectionLook([pen, thick], defaults)?.pen).toEqual({ width: 4.2, mixed: true, color: null });
  });

  it("sizes pen and highlighter strokes separately", () => {
    expect(restyleStrokes([pen, thick, hl], { w: 4 }, defaults)).toEqual([{ w: 4 }, { w: 4, c: "#c62828" }, hl]);
    expect(restyleStrokes([pen, hl], { hlW: 24 }, defaults)).toEqual([pen, { h: 1, c: "#ffe14d", w: 24 }]);
  });

  it("leaves default values off, so unstyled ink stays compact", () => {
    expect(restyleStrokes([thick], { w: 2.4, c: "#26301f" }, defaults)).toEqual([{}]);
    expect(restyleStrokes([{ ...hl, w: 24 }], { hlW: 16 }, defaults)).toEqual([hl]);
  });
});
