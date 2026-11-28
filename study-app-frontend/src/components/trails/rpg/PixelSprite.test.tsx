import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fighterLayers } from "./Fight";
import { computeSpriteLayout, PixelSprite } from "./PixelSprite";

describe("PixelSprite layout", () => {
  it("kojo + straw hat grows the canvas by one row at the top", () => {
    const plain = computeSpriteLayout(["kojo"]);
    const dressed = computeSpriteLayout(fighterLayers("kojo", ["straw-hat"]));
    expect(plain.rows).toBe(11);
    expect(dressed.rows).toBe(12);

    const { container } = render(<PixelSprite name={fighterLayers("kojo", ["straw-hat"])} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 14 12");
  });

  it("pip + scarf places the scarf at column 6, row 5", () => {
    const layers = fighterLayers("pip", ["scarf"]);
    const scarfLayer = layers.find((l) => l.name === "scarf-piece");
    expect(scarfLayer).toEqual({ name: "scarf-piece", x: 6, y: 5 });

    const layout = computeSpriteLayout(layers);
    const row0 = layout.runs.find((r) => r.y === 5 && r.tone === "danger");
    expect(row0?.x).toBe(7);
    const row1 = layout.runs.find((r) => r.y === 6 && r.tone === "danger");
    expect(row1?.x).toBe(6);
  });

  it("a plain name render keeps its old size", () => {
    const layout = computeSpriteLayout(["kojo"]);
    expect(layout.cols).toBe(14);
    expect(layout.rows).toBe(11);

    const { container } = render(<PixelSprite name="kojo" />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 14 11");
  });
});
