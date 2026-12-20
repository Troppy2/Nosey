import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PadShapeTray } from "./PadShapeTray";

afterEach(cleanup);

describe("PadShapeTray", () => {
  it("shows the basic set first and marks the armed shape", () => {
    render(<PadShapeTray value="rect" onPick={() => {}} />);
    expect(screen.getByRole("button", { name: /Box/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Diamond/ }).getAttribute("aria-pressed")).toBe("false");
  });

  it("switches sets and reports the picked shape", () => {
    const onPick = vi.fn();
    render(<PadShapeTray value="rect" onPick={onPick} />);
    fireEvent.click(screen.getByRole("tab", { name: "System" }));
    fireEvent.click(screen.getByRole("button", { name: /Database/ }));
    expect(onPick).toHaveBeenCalledWith("database");
  });

  it("opens on the set of the armed shape", () => {
    render(<PadShapeTray value="sticky" onPick={() => {}} />);
    expect(screen.getByRole("button", { name: /Sticky note/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Notes" }).getAttribute("aria-selected")).toBe("true");
  });
});
