import { describe, expect, it } from "vitest";
import { DEFAULT_SHAPE_SIZE, MIN_SHAPE_SIDE, SHAPES, buildShape, dashPolyline, dropCorners, shapePreview, type ShapeId } from "./padShapes";

function bounds(strokes: { points: number[] }[]) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of strokes) for (let i = 0; i + 1 < s.points.length; i += 2) (xs.push(s.points[i]), ys.push(s.points[i + 1]));
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

describe("padShapes", () => {
  it("builds strokes for every shape in the tray except the text label", () => {
    for (const def of SHAPES) {
      if (def.id === "text") continue;
      const strokes = buildShape(def.id, [100, 100], [300, 220]);
      expect(strokes.length, def.id).toBeGreaterThan(0);
      for (const s of strokes) {
        expect(s.points.length % 2, def.id).toBe(0);
        expect(s.points.length, def.id).toBeGreaterThanOrEqual(4);
        expect(s.points.every(Number.isFinite), def.id).toBe(true);
      }
    }
  });

  it("keeps a box shape inside the dragged box", () => {
    const ids: ShapeId[] = ["rect", "round", "ellipse", "diamond", "database", "cloud", "server", "queue", "terminator"];
    for (const id of ids) {
      const b = bounds(buildShape(id, [100, 100], [300, 220]));
      expect(b.x0, id).toBeGreaterThanOrEqual(99);
      expect(b.y0, id).toBeGreaterThanOrEqual(99);
      expect(b.x1, id).toBeLessThanOrEqual(301);
      expect(b.y1, id).toBeLessThanOrEqual(221);
    }
  });

  it("builds the same shape whichever corner the drag starts from", () => {
    expect(buildShape("rect", [300, 220], [100, 100])).toEqual(buildShape("rect", [100, 100], [300, 220]));
  });

  it("never makes a shape thinner than the minimum side", () => {
    const b = bounds(buildShape("rect", [50, 50], [51, 51]));
    expect(b.x1 - b.x0).toBeGreaterThanOrEqual(MIN_SHAPE_SIDE);
    expect(b.y1 - b.y0).toBeGreaterThanOrEqual(MIN_SHAPE_SIDE);
  });

  it("makes a linear shape follow the drag, with a head at the far end", () => {
    const line = buildShape("line", [10, 10], [210, 10]);
    expect(line).toHaveLength(1);
    expect(line[0].points).toEqual([10, 10, 210, 10]);
    const arrow = buildShape("arrow", [10, 10], [210, 10]);
    expect(arrow).toHaveLength(2);
    expect(arrow[1].points.slice(2, 4)).toEqual([210, 10]);
    expect(buildShape("double", [10, 10], [210, 10])).toHaveLength(3);
  });

  it("draws the async arrow as dashes, so the stroke format needs no dash support", () => {
    const strokes = buildShape("dashed", [0, 0], [400, 0], 2);
    expect(strokes.length).toBeGreaterThan(5);
    const dashes = strokes.slice(0, -1);
    expect(bounds(dashes).x1).toBeGreaterThan(300);
    expect(dashes.every((s) => s.points.length === 4)).toBe(true);
  });

  it("fills a sticky note with highlighter bands, and previews skip them", () => {
    const sticky = buildShape("sticky", [0, 0], [200, 150]);
    expect(sticky.some((s) => s.fill)).toBe(true);
    expect(sticky.filter((s) => !s.fill)).toHaveLength(2);
    expect(shapePreview("sticky", 44, 34)).toHaveLength(2);
  });

  it("drops a tapped shape at the default size centred on the tap, and a line flat", () => {
    const [a, b] = dropCorners("rect", [500, 400]);
    expect(b[0] - a[0]).toBe(DEFAULT_SHAPE_SIZE[0]);
    expect((a[0] + b[0]) / 2).toBe(500);
    expect((a[1] + b[1]) / 2).toBe(400);
    const [c, d] = dropCorners("arrow", [500, 400]);
    expect(c[1]).toBe(d[1]);
  });

  it("splits a polyline into dashes of the right length", () => {
    const pieces = dashPolyline([[0, 0], [100, 0]], 10, 10);
    expect(pieces).toHaveLength(5);
    expect(pieces[0]).toEqual([[0, 0], [10, 0]]);
    expect(pieces[1][0][0]).toBeCloseTo(20);
  });

  it("gives every shape in the tray a preview", () => {
    for (const def of SHAPES) expect(shapePreview(def.id, 44, 34).length, def.id).toBeGreaterThan(0);
  });
});
