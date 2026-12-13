import { afterEach, describe, expect, it, vi } from "vitest";

import { loadSavedView, MarkDoneButton, normalizeCodeWorkspace, saveView } from "./LeetCodeMode";

afterEach(() => sessionStorage.clear());

describe("Mark done button", () => {
  const render = (solved: boolean, pendingBank: boolean) => {
    const onToggle = vi.fn();
    const onBankDone = vi.fn();
    const { props } = MarkDoneButton({ solved, pendingBank, onToggle, onBankDone });
    return { props, onToggle, onBankDone };
  };

  it("offers to mark an unsolved problem done", () => {
    const { props, onToggle } = render(false, false);
    expect(props["aria-label"]).toBe("Mark done");
    expect(props.children).toBe("Mark done");
    props.onClick();
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("offers to undo a solved problem", () => {
    const { props, onToggle } = render(true, false);
    expect(props["aria-label"]).toBe("Mark incomplete");
    expect(props.children).toBe("Done");
    expect(props.className).toContain("lc-toolbar-btn--done");
    props.onClick();
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("completes the bank run instead of toggling when one is pending", () => {
    const { props, onToggle, onBankDone } = render(true, true);
    expect(props.children).toBe("Done in bank");
    props.onClick();
    expect(onBankDone).toHaveBeenCalledOnce();
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe("KojoCode view survives a reload", () => {
  it("restores the screen the user was on", () => {
    saveView({ type: "banks" });
    expect(loadSavedView()).toEqual({ type: "banks" });
    saveView({ type: "category", categoryId: "arrays" });
    expect(loadSavedView()).toEqual({ type: "category", categoryId: "arrays" });
  });

  it("restores an open catalog problem", () => {
    saveView({ type: "problem", categoryId: "arrays", problemSlug: "two-sum" });
    expect(loadSavedView()).toEqual({ type: "problem", categoryId: "arrays", problemSlug: "two-sum" });
  });

  it("falls back to the category when the problem no longer exists", () => {
    saveView({ type: "problem", categoryId: "arrays", problemSlug: "custom-deleted" });
    expect(loadSavedView()).toEqual({ type: "category", categoryId: "arrays" });
  });

  it("starts on the tree with nothing saved or a corrupt value", () => {
    expect(loadSavedView()).toEqual({ type: "tree" });
    sessionStorage.setItem("nosey_lc_view", "{not json");
    expect(loadSavedView()).toEqual({ type: "tree" });
    sessionStorage.setItem("nosey_lc_view", JSON.stringify({ type: "admin" }));
    expect(loadSavedView()).toEqual({ type: "tree" });
  });
});

describe("saved code workspaces", () => {
  it("keep the bank run and drill markers through a reload", () => {
    const workspace = normalizeCodeWorkspace({
      tabs: [
        { id: "a", name: "Tab 1", code: "x" },
        { id: "b", name: "Bank", code: "", bankRun: "2026-10-22T10:00:00+00:00" },
        { id: "c", name: "Pass 2", code: "", drillPass: 2 },
      ],
      activeTabId: "b",
    });
    expect(workspace?.tabs[1]).toEqual({ id: "b", name: "Bank", code: "", bankRun: "2026-10-22T10:00:00+00:00" });
    expect(workspace?.tabs[2]).toEqual({ id: "c", name: "Pass 2", code: "", drillPass: 2 });
  });
});
