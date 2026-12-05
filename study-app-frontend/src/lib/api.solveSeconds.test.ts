import { describe, expect, it } from "vitest";
import { solveSeconds } from "./api";

describe("solveSeconds", () => {
  it("keeps a clock that ran on for days inside the server's one-day cap", () => {
    expect(solveSeconds(5000 * 60)).toBe(24 * 60 * 60);
  });

  it("rounds normal times and floors bad ones at zero", () => {
    expect(solveSeconds(91.6)).toBe(92);
    expect(solveSeconds(-4)).toBe(0);
    expect(solveSeconds(Number.NaN)).toBe(0);
  });
});
