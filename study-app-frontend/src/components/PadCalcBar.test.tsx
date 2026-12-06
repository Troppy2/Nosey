import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PadCalcResult } from "../lib/types";
import { PadCalcBar, prettyExpression } from "./PadCalcBar";

const ok: PadCalcResult = { ok: true, expression: "3*sqrt(25)+1/4", value: "15.25", exact: null, error: null, error_kind: null };
const refused: PadCalcResult = {
  ok: false, expression: "2x+1", value: null, exact: null,
  error: "Numbers only: Kojo won't work out letters or variables. Circle just the numbers.", error_kind: "variable",
};

afterEach(cleanup);

describe("PadCalcBar", () => {
  it("shows what Kojo read and pastes the value", () => {
    const onPaste = vi.fn();
    render(<PadCalcBar busy={false} result={ok} onPaste={onPaste} onRecalculate={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("= 15.25")).toBeTruthy();
    expect(screen.getByText(prettyExpression(ok.expression as string))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Paste" }));
    expect(onPaste).toHaveBeenCalledWith("15.25");
  });

  it("has no Paste on a refusal, and Edit recalculates the typed fix", () => {
    const onRecalculate = vi.fn();
    render(<PadCalcBar busy={false} result={refused} onPaste={vi.fn()} onRecalculate={onRecalculate} onClose={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Paste" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const input = screen.getByLabelText("Expression to work out") as HTMLInputElement;
    expect(input.value).toBe("2x+1");
    fireEvent.change(input, { target: { value: "2*3+1" } });
    fireEvent.click(screen.getByRole("button", { name: "Work it out" }));
    expect(onRecalculate).toHaveBeenCalledWith("2*3+1");
  });

  it("shows a loader with no actions while Kojo reads", () => {
    render(<PadCalcBar busy result={null} onPaste={vi.fn()} onRecalculate={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/reading your work/i)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("prettifies the grammar for display", () => {
    expect(prettyExpression("2*pi*sqrt(4)")).toBe("2\u00b7\u03c0\u00b7\u221a(4)");
  });
});
