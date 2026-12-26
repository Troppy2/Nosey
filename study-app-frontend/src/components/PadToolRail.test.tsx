import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PadToolRail, PAD_PEN_COLORS, type PadRailActions, type PadRailPrefs } from "./PadToolRail";

// Hiding the tools is remembered in localStorage, so each test gets an empty one.
beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
    clear: () => saved.clear(),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const prefs: PadRailPrefs = {
  color: "#26301f",
  width: 2.4,
  hlColor: "#ffe14d",
  hlWidth: 16,
  eraseMode: "stroke",
  eraserPx: 16,
  straighten: false,
  penPresets: [{ color: "#26301f", width: 1.6 }],
  hlPresets: [],
};

const penLook = { width: 2.4, mixed: false, color: "#26301f" };
const hlLook = { width: 16, mixed: true, color: null };

function actions(): PadRailActions {
  const fns = {} as Record<string, unknown>;
  for (const key of [
    "chooseTool", "chooseShape", "setLabelText", "setColor", "setWidth", "setHlColor", "setHlWidth", "setEraseMode", "setEraserPx", "setStraighten",
    "savePreset", "applyPreset", "deletePreset", "undo", "redo", "clear", "paste", "copy", "copyPicture", "calculate",
    "restyle", "endRestyle", "duplicate", "deleteSelection", "zoomIn", "zoomOut", "zoomReset", "fit", "toggleFinger",
  ]) fns[key] = vi.fn();
  return fns as unknown as PadRailActions;
}

function renderRail(overrides: Partial<React.ComponentProps<typeof PadToolRail>> = {}) {
  const a = actions();
  render(
    <PadToolRail
      layout="side"
      tool="pen"
      shapeId="rect"
      labelText=""
      selectMode="lasso"
      prefs={prefs}
      limits={{ penWidth: [1, 10], hlWidth: [8, 32], eraser: [6, 64], zoom: [0.1, 8] }}
      selection={null}
      calcActive={false}
      calcBusy={false}
      canUndo
      canRedo={false}
      canClear
      zoom={1}
      allowFingerDraw={false}
      actions={a}
      {...overrides}
    />,
  );
  return a;
}

describe("PadToolRail", () => {
  it("swipes the tools off the edge without pressing the one under the finger", () => {
    const a = renderRail();
    const clear = screen.getByRole("button", { name: "Clear the page" });
    const rail = screen.getByRole("toolbar");
    rail.setPointerCapture = vi.fn();
    // jsdom has no PointerEvent, so these are mouse events with a pointer id.
    const send = (type: string, clientX: number) =>
      fireEvent(clear, Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY: 100 }), { pointerId: 1 }));
    send("pointerdown", 100);
    send("pointermove", 180);
    send("pointerup", 180);
    fireEvent.click(clear);
    expect(a.clear).not.toHaveBeenCalled();
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Show tools" })).toBeTruthy();
  });

  it("hides the tools, Clear included, and brings them back", () => {
    renderRail();
    fireEvent.click(screen.getByRole("button", { name: "Hide tools" }));
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.queryByRole("region", { name: "Tool options" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show tools" }));
    expect(screen.getByRole("button", { name: "Clear the page" })).toBeTruthy();
  });

  it("opens the pen panel on the side layout and picks a colour", () => {
    const a = renderRail();
    expect(screen.getByRole("region", { name: "Tool options" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: PAD_PEN_COLORS[1] }));
    expect(a.setColor).toHaveBeenCalledWith(PAD_PEN_COLORS[1]);
  });

  it("starts folded on the bottom layout, so a small pad is not covered", () => {
    renderRail({ layout: "bottom" });
    expect(screen.queryByRole("region", { name: "Tool options" })).toBeNull();
  });

  it("folds the panel when the active tool is tapped again", () => {
    const a = renderRail();
    fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Pen" }));
    expect(screen.queryByRole("region", { name: "Tool options" })).toBeNull();
    expect(a.chooseTool).not.toHaveBeenCalled();
  });

  it("switches tool and opens the panel when another tool is tapped", () => {
    const a = renderRail({ layout: "bottom" });
    fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Eraser" }));
    expect(a.chooseTool).toHaveBeenCalledWith("erase", undefined);
    expect(screen.getByRole("region", { name: "Tool options" })).toBeTruthy();
  });

  it("offers both selection types, and selection actions only with a selection", () => {
    const a = renderRail({ tool: "select" });
    fireEvent.click(screen.getByRole("button", { name: /Box/ }));
    expect(a.chooseTool).toHaveBeenCalledWith("select", "box");
    expect(screen.queryByRole("button", { name: /Duplicate/ })).toBeNull();
    cleanup();
    const b = renderRail({ tool: "select", selection: { pen: penLook, hl: null } });
    fireEvent.click(screen.getByRole("button", { name: /Duplicate/ }));
    expect(b.duplicate).toHaveBeenCalled();
  });

  it("sizes the selected pen ink and highlighter separately", () => {
    const a = renderRail({ tool: "select", selection: { pen: penLook, hl: hlLook } });
    fireEvent.change(screen.getByRole("slider", { name: "Pen size" }), { target: { value: "5" } });
    expect(a.restyle).toHaveBeenLastCalledWith({ w: 5 });
    const hl = screen.getByRole("slider", { name: "Highlighter size" });
    expect(hl.getAttribute("aria-valuetext")).toBe("Mixed");
    fireEvent.change(hl, { target: { value: "24" } });
    expect(a.restyle).toHaveBeenLastCalledWith({ hlW: 24 });
    fireEvent.pointerUp(hl);
    expect(a.endRestyle).toHaveBeenCalled();
  });

  it("shows only the size of the kind of ink selected", () => {
    renderRail({ tool: "select", selection: { pen: null, hl: hlLook } });
    expect(screen.getAllByRole("slider")).toHaveLength(1);
    expect(screen.getByRole("slider", { name: "Highlighter size" })).toBeTruthy();
  });

  it("disables undo and redo from the history it is given", () => {
    renderRail({ canUndo: false, canRedo: true });
    expect((screen.getByRole("button", { name: /^Undo/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Redo/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("saves and applies presets", () => {
    const a = renderRail();
    fireEvent.click(screen.getByRole("button", { name: /Save these settings/ }));
    expect(a.savePreset).toHaveBeenCalledWith("pen");
    fireEvent.click(screen.getByRole("button", { name: "Use preset 1" }));
    expect(a.applyPreset).toHaveBeenCalledWith("pen", 0);
  });

  it("opens the shapes tray, picks a shape and shows the label field for text", () => {
    const a = renderRail({ tool: "shapes" });
    fireEvent.click(screen.getByRole("tab", { name: "System" }));
    fireEvent.click(screen.getByRole("button", { name: /Database/ }));
    expect(a.chooseShape).toHaveBeenCalledWith("database");
    cleanup();
    const b = renderRail({ tool: "shapes", shapeId: "text" });
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "API" } });
    expect(b.setLabelText).toHaveBeenCalledWith("API");
  });
});
