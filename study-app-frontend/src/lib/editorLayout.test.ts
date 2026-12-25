import { describe, expect, it } from "vitest";
import {
  initialLayout,
  panels,
  readLayout,
  readFixedLayout,
  reduceLayout,
  tabs,
  type Edge,
} from "./editorLayout";

describe("editor layout", () => {
  it("persists in-pane order and rejects cross-pane reorder requests", () => {
    const fixed = initialLayout();
    const reordered = reduceLayout(fixed,{type:"reorder",id:"left",tab:"Notes",before:"Description"});
    expect(panels(readFixedLayout(JSON.stringify(reordered)).root)[0].tabs[0]).toBe("Notes");
    expect(panels(reduceLayout(reordered,{type:"reorder",id:"code",tab:"Notes",before:"Code"}).root)[1].tabs).toEqual(["Code"]);
  });
  it("restores fixed tab order and panes while retaining valid saved split sizes", () => {
    let old = reduceLayout(initialLayout(), {type:"move", tab:"Notes", to:"code", edge:"center"});
    old = reduceLayout(old, {type:"resize",id:"columns",ratio:0.46});
    old = reduceLayout(old, {type:"max",id:"code"});
    const fixed = readFixedLayout(JSON.stringify(old));
    expect(fixed.max).toBeNull();
    expect(panels(fixed.root).map((panel) => panel.tabs)).toEqual(panels(initialLayout().root).map((panel) => panel.tabs));
    expect(fixed.root.kind === "split" && fixed.root.ratio).toBe(0.46);
  });
  it("reorders within a panel and preserves the code tab when a panel disappears", () => {
    const reordered = reduceLayout(initialLayout(), {
      type: "move",
      tab: "Notes",
      to: "left",
      edge: "center",
      before: "Description",
    });
    expect(panels(reordered.root)[0].tabs[0]).toBe("Notes");
    const merged = reduceLayout(reordered, {
      type: "move",
      tab: "Code",
      to: "left",
      edge: "center",
    });
    expect(panels(merged.root)).toHaveLength(2);
    expect(
      panels(merged.root)
        .flatMap((p) => p.tabs)
        .sort(),
    ).toEqual([...tabs].sort());
  });
  it.each(["left", "right", "top", "bottom"] as Edge[])(
    "splits on the %s edge",
    (edge) => {
      const split = reduceLayout(initialLayout(), {
        type: "move",
        tab: "Notes",
        to: "code",
        edge,
      });
      expect(panels(split.root)).toHaveLength(4);
      expect(readLayout(JSON.stringify(split))).toEqual(split);
    },
  );
  it("restores maximized panels and expands a collapsed panel on tab selection", () => {
    const max = reduceLayout(initialLayout(), { type: "max", id: "bottom" });
    expect(max.max).toBe("bottom");
    expect(reduceLayout(max, { type: "max", id: "bottom" }).max).toBeNull();
    const collapsed = reduceLayout(max, { type: "collapse", id: "bottom" });
    expect(panels(collapsed.root)[2].collapsed).toBe(true);
    const selected = reduceLayout(collapsed, {
      type: "select",
      tab: "Complexity",
    });
    expect(panels(selected.root)[2]).toMatchObject({
      active: "Complexity",
      collapsed: false,
    });
    expect(reduceLayout(selected, { type: "reset" })).toEqual(initialLayout());
  });
  it("rejects corrupt and incomplete preferences", () => {
    expect(readLayout("{")).toEqual(initialLayout());
    const layout = initialLayout();
    panels(layout.root)[0].tabs.pop();
    expect(readLayout(JSON.stringify(layout))).toEqual(initialLayout());
  });

  it("never leaves both panels of a column folded", () => {
    const codeFolded = reduceLayout(initialLayout(), { type: "collapse", id: "code" });
    const both = reduceLayout(codeFolded, { type: "collapse", id: "bottom" });
    const [, code, bottom] = panels(both.root);
    expect(bottom.collapsed).toBe(true);
    expect(code.collapsed).toBe(false);
    // Unfolding does not touch the neighbor.
    const unfolded = reduceLayout(both, { type: "collapse", id: "bottom" });
    expect(panels(unfolded.root).map((p) => p.collapsed)).toEqual([false, false, false]);
  });
  it("folds a whole side of a row, never both sides, and reopens it with room (GH #245)", () => {
    const folded = reduceLayout(initialLayout(), { type: "fold", id: "columns", side: "b", folded: true });
    expect(panels(folded.root).map((p) => p.collapsed)).toEqual([false, true, true]);
    // The other side cannot fold while this one is folded.
    expect(reduceLayout(folded, { type: "fold", id: "columns", side: "a", folded: true })).toBe(folded);
    const squeezed = reduceLayout(folded, { type: "resize", id: "columns", ratio: 0.88 });
    const opened = reduceLayout(squeezed, { type: "open", id: "bottom" });
    expect(panels(opened.root).map((p) => p.collapsed)).toEqual([false, false, false]);
    expect(opened.root.kind === "split" && opened.root.ratio).toBeCloseTo(0.7);
    // Opening a side that already has room keeps its size.
    expect(reduceLayout(folded, { type: "open", id: "code" }).root.kind === "split" && reduceLayout(folded, { type: "open", id: "code" }).root).toMatchObject({ ratio: 0.42 });
  });
  it("folds the test pane to its strip, keeps the code open, and reopens it with room", () => {
    const folded = reduceLayout(initialLayout(), { type: "fold", id: "rows", side: "b", folded: true });
    expect(panels(folded.root).map((p) => p.collapsed)).toEqual([false, false, true]);
    expect(panels(readFixedLayout(JSON.stringify(folded)).root).map((p) => p.collapsed)).toEqual([false, false, true]);
    // The code above cannot fold too.
    expect(reduceLayout(folded, { type: "fold", id: "rows", side: "a", folded: true })).toBe(folded);
    const squeezed = reduceLayout(folded, { type: "resize", id: "rows", ratio: 0.88 });
    const opened = reduceLayout(squeezed, { type: "open", id: "bottom" });
    expect(panels(opened.root).map((p) => p.collapsed)).toEqual([false, false, false]);
    expect(opened.root).toMatchObject({ ratio: 0.42, b: { ratio: 0.7 } });
  });
  it("tucks a too-narrow pane's side and keeps folds across reloads", () => {
    const tucked = reduceLayout(initialLayout(), { type: "tuck", id: "left" });
    expect(panels(tucked.root)[0].collapsed).toBe(true);
    expect(panels(readFixedLayout(JSON.stringify(tucked)).root)[0].collapsed).toBe(true);
    // A saved layout with both sides folded opens one of them.
    const both = { ...tucked, root: { ...tucked.root, b: { ...(tucked.root as never as { b: object }).b } } };
    const all = JSON.parse(JSON.stringify(both).replace(/"collapsed":false/g, '"collapsed":true'));
    expect(panels(readFixedLayout(JSON.stringify(all)).root).map((p) => p.collapsed)).toEqual([true, false, false]);
  });
  it("keeps the split sizes of a layout saved before the Similar tab existed", () => {
    const old = reduceLayout(initialLayout(), {type:"resize",id:"columns",ratio:0.33});
    const raw = JSON.stringify(old).replace('"Similar",', "");
    expect(raw).not.toContain("Similar");
    const read = readLayout(raw);
    expect(read.root.kind === "split" && read.root.ratio).toBe(0.33);
    expect(panels(read.root)[0].tabs.slice(0, 2)).toEqual(["Description", "Similar"]);
    const fixed = readFixedLayout(raw);
    expect(fixed.root.kind === "split" && fixed.root.ratio).toBe(0.33);
  });
  it("puts the Scratch pad tab after Notes, and keeps the sizes of a layout saved before it existed", () => {
    expect(panels(initialLayout().root)[0].tabs).toEqual([
      "Description", "Similar", "Solutions", "Kojo", "Notes", "Scratch pad", "Submissions",
    ]);
    const old = reduceLayout(initialLayout(), {type:"resize",id:"columns",ratio:0.3});
    const raw = JSON.stringify(old).replace('"Scratch pad",', "");
    expect(raw).not.toContain("Scratch pad");
    const read = readLayout(raw);
    expect(read.root.kind === "split" && read.root.ratio).toBe(0.3);
    const tabs = panels(read.root)[0].tabs;
    expect(tabs[tabs.indexOf("Notes") + 1]).toBe("Scratch pad");
  });
});
