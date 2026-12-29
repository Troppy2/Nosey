import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import bankRaw from "../../../study-app-backend/src/data/sd_mock_prompts.json?raw";
import { SD_CONCEPTS } from "../data/systemDesign";
import { SD_SOLUTIONS } from "../data/systemDesign/solutions";
import { SdSolutionVideo } from "./SdSolutionVideo";

const bank = JSON.parse(bankRaw) as Array<{ id: string }>;

// The player is lazy: load it first, so a busy machine does not time the test out.
beforeAll(() => import("./SdKojoVideo"));
afterEach(cleanup);

function open(label: string) {
  const details = screen.getByText(label).closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
}

describe("SdSolutionVideo", () => {
  it("loads the video only once opened", () => {
    render(<SdSolutionVideo questionId="rate-limiter" />);
    expect(document.querySelector("iframe")).toBeNull();
    open("Watch a solution");
    expect(document.querySelector("iframe")?.src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/MIJFyUPG4Z4\?/);
  });

  it("does not call a video for a different prompt the solution", () => {
    render(<SdSolutionVideo questionId="order-inventory" />);
    expect(screen.queryByText("Watch a solution")).toBeNull();
    expect(screen.getByText("Watch a related video")).toBeTruthy();
  });

  it("renders nothing for a question without a video", () => {
    const { container } = render(<SdSolutionVideo questionId="no-such-question" />);
    expect(container.innerHTML).toBe("");
  });

  it("offers Kojo's own video where there is one, and opens it", async () => {
    render(<SdSolutionVideo questionId="interview-framework" question="Design a polling app." />);
    fireEvent.click(screen.getByRole("button", { name: "Watch Kojo explain it" }));
    const dialog = await screen.findByRole("dialog", { name: "Kojo explains: Design a polling app" });
    expect(dialog.textContent).toContain("Design a polling app.");
    fireEvent.click(screen.getByRole("button", { name: "Close video" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("only lists questions that exist", () => {
    const known = new Set([...bank.map((prompt) => prompt.id), ...SD_CONCEPTS.map((concept) => concept.id)]);
    expect(Object.keys(SD_SOLUTIONS).filter((id) => !known.has(id))).toEqual([]);
  });
});
