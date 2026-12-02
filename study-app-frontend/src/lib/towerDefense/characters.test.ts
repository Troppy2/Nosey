import { describe, expect, it } from "vitest";
import {
  CHAR_COLS,
  CHAR_ROWS,
  PIN_X,
  PIN_Y,
  blankGrid,
  clampPin,
  fill,
  fitGrid,
  isBlank,
  paint,
  problem,
  templates,
} from "./characters";

// Same set as services/tower_defense/registry.py CHAR_PALETTE.
const SERVER_PALETTE = new Set(".#dDmlbwWkenrycIispPog");

describe("character grid", () => {
  it("a blank grid is 12 rows of 14 empty pixels", () => {
    const g = blankGrid();
    expect(g).toHaveLength(CHAR_ROWS);
    expect(g.every((r) => r.length === CHAR_COLS)).toBe(true);
    expect(isBlank(g)).toBe(true);
  });

  it("paint mirrors across the middle", () => {
    const g = paint(blankGrid(), 1, 2, "k", true);
    expect(g[2][1]).toBe("k");
    expect(g[2][CHAR_COLS - 2]).toBe("k");
    expect(isBlank(g)).toBe(false);
  });

  it("paint ignores cells off the grid and never mutates the input", () => {
    const g = blankGrid();
    expect(paint(g, -1, 0, "k")).toEqual(g);
    paint(g, 0, 0, "k");
    expect(isBlank(g)).toBe(true);
  });

  it("fill floods one connected area only", () => {
    let g = blankGrid();
    for (let y = 0; y < CHAR_ROWS; y += 1) g = paint(g, 5, y, "k"); // a wall at x = 5
    g = fill(g, 0, 0, "r");
    expect(g[0][0]).toBe("r");
    expect(g[11][4]).toBe("r");
    expect(g[0][6]).toBe(".");
    expect(g[3][5]).toBe("k");
  });

  it("fitGrid pads short art at the top and drops unknown characters", () => {
    const g = fitGrid(["kk", "Zk"]);
    expect(g).toHaveLength(CHAR_ROWS);
    expect(g[CHAR_ROWS - 2].startsWith("kk")).toBe(true);
    expect(g[CHAR_ROWS - 1].startsWith(".k")).toBe(true);
  });

  it("templates are valid characters the server accepts", () => {
    const all = templates();
    expect(all.map((t) => t.key)).toEqual(["kojo", "pip", "quill", "moss", "blank"]);
    for (const t of all) {
      expect(t.grid).toHaveLength(CHAR_ROWS);
      for (const row of t.grid) {
        expect(row).toHaveLength(CHAR_COLS);
        for (const ch of row) expect(SERVER_PALETTE.has(ch)).toBe(true);
      }
      for (const [x, y] of Object.values(t.pins)) {
        expect(x).toBeGreaterThanOrEqual(PIN_X[0]);
        expect(x).toBeLessThanOrEqual(PIN_X[1]);
        expect(y).toBeGreaterThanOrEqual(PIN_Y[0]);
        expect(y).toBeLessThanOrEqual(PIN_Y[1]);
      }
    }
    expect(isBlank(all[0].grid)).toBe(false);
  });

  it("clampPin keeps pins in the server's range", () => {
    expect(clampPin(-20, 50)).toEqual([PIN_X[0], PIN_Y[1]]);
  });

  it("problem mirrors the server's checks", () => {
    expect(problem("  ", templates()[0].grid)).toMatch(/name/);
    expect(problem("x".repeat(25), templates()[0].grid)).toMatch(/at most/);
    expect(problem("Toast", blankGrid())).toMatch(/Draw/);
    expect(problem("Toast", templates()[0].grid)).toBeNull();
  });
});
