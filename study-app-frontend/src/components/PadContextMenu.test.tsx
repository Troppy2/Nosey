import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PadContextMenu, menuTop, type PadMenuActions } from "./PadContextMenu";

afterEach(cleanup);

function renderMenu(overrides: Partial<React.ComponentProps<typeof PadContextMenu>> = {}) {
  const actions = Object.fromEntries(
    ["restyle", "endRestyle", "copy", "duplicate", "calculate", "deleteSelection", "chooseTool", "paste", "undo", "redo", "fit", "dismiss"].map((k) => [k, vi.fn()]),
  ) as unknown as PadMenuActions;
  render(
    <PadContextMenu
      x={20}
      y={20}
      selection={null}
      tool="pen"
      limits={{ penWidth: [1, 10], hlWidth: [8, 32], eraser: [6, 64], zoom: [0.1, 8] }}
      canUndo
      canRedo={false}
      actions={actions}
      {...overrides}
    />,
  );
  return actions;
}

const pen = { width: 2.4, mixed: false, color: "#26301f" };
const hl = { width: 16, mixed: false, color: "#ffe14d" };

describe("PadContextMenu", () => {
  it("offers page actions on empty paper", () => {
    const a = renderMenu();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Eraser" }));
    expect(a.chooseTool).toHaveBeenCalledWith("erase");
    expect((screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers size and actions on ink", () => {
    const a = renderMenu({ selection: { pen, hl } });
    fireEvent.change(screen.getByRole("slider", { name: "Highlighter size" }), { target: { value: "20" } });
    expect(a.restyle).toHaveBeenCalledWith({ hlW: 20 });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(a.duplicate).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("has no math on highlighter alone", () => {
    renderMenu({ selection: { pen: null, hl } });
    expect(screen.queryByRole("button", { name: "Work out math" })).toBeNull();
    expect(screen.queryByRole("slider", { name: "Pen size" })).toBeNull();
  });

  it("opens clear of the ink when it can, else at the pen", () => {
    expect(menuTop(100, 300, 800, { top: 90, bottom: 110 })).toBe(126);
    expect(menuTop(600, 300, 800, { top: 590, bottom: 610 })).toBe(274);
    // Ink taller than the reach: at the pen.
    expect(menuTop(300, 300, 800, { top: 20, bottom: 780 })).toBe(300);
    // No room either way: still whole on screen.
    expect(menuTop(200, 380, 400, { top: 190, bottom: 210 })).toBe(8);
  });

  it("closes on a press outside, not inside, and never shows the browser's menu", () => {
    const a = renderMenu();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Undo" }));
    expect(a.dismiss).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(a.dismiss).toHaveBeenCalledTimes(1);
    // false: the default was prevented.
    expect(fireEvent.contextMenu(screen.getByRole("dialog"))).toBe(false);
  });
});
