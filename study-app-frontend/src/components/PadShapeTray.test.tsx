import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PadShapeTray } from "./PadShapeTray";

describe("PadShapeTray", () => {
  it("shows the basic set first and marks the armed shape", () => {
    render(<PadShapeTray value="rect" onPick={() => {}} />);
    expect(screen.getByRole("button", { name: /Box/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Diamond/ })).toHaveAttribute("aria-pressed", "false");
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
    expect(screen.getByRole("button", { name: /Sticky note/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
  });
});
