import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SD_DESIGN_SECTIONS, SD_RUBRIC } from "../data/systemDesign/rubric";
import type { DesignExercise } from "../data/systemDesign/types";
import type { SdDesignGradeResult, SdVerdict } from "../lib/types";
import { SdDesignPanel } from "./SdDesignPanel";

vi.mock("../lib/api", () => ({
  getSystemDesignDesign: vi.fn(),
  gradeSystemDesignDesign: vi.fn(),
  scopeKey: (key: string) => `test:${key}`,
}));
// The scratch pad is a large canvas component; the panel only needs its
// trigger to exist and to hand back drawing data.
vi.mock("./ScratchPad", () => ({
  ScratchPadTrigger: () => <button type="button">Draw your design</button>,
  emptyScratchPad: () => ({ version: 1, strokes: [] }),
  parseScratchPadJson: () => ({ version: 1, strokes: [] }),
  serializeScratchPad: () => "{}",
  exportScratchPadPng: () => null,
}));

const { getSystemDesignDesign, gradeSystemDesignDesign } = await import("../lib/api");
const mockedState = vi.mocked(getSystemDesignDesign);
const mockedGrade = vi.mocked(gradeSystemDesignDesign);

const REQUIREMENTS =
  "Users shorten a long URL and get a short code; opening the code redirects. Redirects under 100 ms, highly available, codes unique.";

const DESIGN: DesignExercise = {
  prompt: "Design a URL shortener like Bitly.",
  scope: "100M new links a day.",
  reference: "REFERENCE: base62 codes from a counter.",
};

function result(verdict: SdVerdict, passed: boolean): SdDesignGradeResult {
  return {
    sections: {},
    rows: SD_RUBRIC.map((row) => ({ id: row.id, label: row.label, verdict, note: `${row.label} note` })),
    total: passed ? 16 : 8,
    maxTotal: 24,
    passed,
    verdict,
    summary: "Solid start. Add a cache for redirects.",
    createdAt: null,
    conceptCompleted: false,
  };
}

function renderPanel(onGraded = vi.fn(), design: DesignExercise = DESIGN, conceptId = "bitly") {
  render(
    <MemoryRouter>
      <SdDesignPanel conceptId={conceptId} design={design} done={false} onGraded={onGraded} />
    </MemoryRouter>,
  );
  return onGraded;
}

const PRACTICE: DesignExercise = { ...DESIGN, focus: ["api", "tradeoffs"] };

// This jsdom setup exposes no localStorage; the panel keeps drafts there.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
});

beforeEach(() => {
  localStorage.clear();
  mockedState.mockResolvedValue({ attempt: null, attempts: 0 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SdDesignPanel", () => {
  it("shows the prompt and one text box per design section", async () => {
    renderPanel();
    expect(await screen.findByText(/Design a URL shortener like Bitly/)).toBeTruthy();
    for (const section of SD_DESIGN_SECTIONS) {
      expect(screen.getByLabelText(section.label)).toBeTruthy();
    }
  });

  it("keeps the reference design hidden before the first attempt", async () => {
    renderPanel();
    await screen.findByText(/Design a URL shortener like Bitly/);
    expect(screen.queryByText(/REFERENCE: base62/)).toBeNull();
  });

  it("asks for some writing before grading, without calling Kojo", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Ask Kojo to grade" }));
    expect(await screen.findByText(/Write at least/)).toBeTruthy();
    expect(mockedGrade).not.toHaveBeenCalled();
  });

  it("sends the sections and shows every rubric row, then reveals the reference", async () => {
    mockedGrade.mockResolvedValue(result("pass", true));
    const onGraded = renderPanel();
    fireEvent.change(await screen.findByLabelText("Requirements"), {
      target: { value: REQUIREMENTS },
    });
    fireEvent.change(screen.getByLabelText("API"), { target: { value: "POST /links and GET /{code}" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask Kojo to grade" }));

    await waitFor(() => expect(mockedGrade).toHaveBeenCalledTimes(1));
    const [conceptId, payload] = mockedGrade.mock.calls[0];
    expect(conceptId).toBe("bitly");
    expect(payload.sections.api).toBe("POST /links and GET /{code}");
    expect(payload.reference).toBe(DESIGN.reference);
    expect(Object.keys(payload.sections)).toEqual(SD_DESIGN_SECTIONS.map((s) => s.id));

    for (const row of SD_RUBRIC) expect(await screen.findByText(`${row.label} note`)).toBeTruthy();
    expect(screen.getByText(/Add a cache for redirects/)).toBeTruthy();
    expect(screen.getByText(/REFERENCE: base62/)).toBeTruthy();
    expect(onGraded).toHaveBeenCalled();
  });

  it("links a weak row to the modules that teach it", async () => {
    mockedGrade.mockResolvedValue(result("needs_work", false));
    renderPanel();
    fireEvent.change(await screen.findByLabelText("Requirements"), {
      target: { value: REQUIREMENTS },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask Kojo to grade" }));
    const link = await screen.findAllByRole("link", { name: /Back-of-the-envelope estimates/ });
    expect(link[0].getAttribute("href")).toBe("/system-design/back-of-envelope");
  });

  it("restores the last graded attempt and shows the reference", async () => {
    mockedState.mockResolvedValue({
      attempt: { ...result("pass", true), sections: { api: "GET /{code}" } },
      attempts: 2,
    });
    renderPanel();
    await waitFor(() => expect((screen.getByLabelText("API") as HTMLTextAreaElement).value).toBe("GET /{code}"));
    expect(screen.getByText(/REFERENCE: base62/)).toBeTruthy();
  });

  it("shows the grader error and keeps the writing", async () => {
    mockedGrade.mockRejectedValue(new Error("Kojo can't grade designs right now."));
    renderPanel();
    fireEvent.change(await screen.findByLabelText("Requirements"), {
      target: { value: REQUIREMENTS },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask Kojo to grade" }));
    expect(await screen.findByText(/can't grade designs right now/)).toBeTruthy();
    expect((screen.getByLabelText("Requirements") as HTMLTextAreaElement).value).toBe(REQUIREMENTS);
  });
  describe("a module's practice design", () => {
    it("shows only the sections it grades and says which rows Kojo grades", async () => {
      renderPanel(vi.fn(), PRACTICE, "dataflow");
      expect(await screen.findByLabelText("API")).toBeTruthy();
      expect(screen.getByLabelText("Trade-offs")).toBeTruthy();
      expect(screen.queryByLabelText("Requirements")).toBeNull();
      expect(screen.queryByLabelText("Estimates")).toBeNull();
      expect(screen.getByText(/Kojo grades only API and Trade-offs\./)).toBeTruthy();
    });

    it("sends only the focus sections and asks for less writing than a case study", async () => {
      mockedGrade.mockResolvedValue({ ...result("pass", true), maxTotal: 6, passTotal: 4, total: 4 });
      renderPanel(vi.fn(), PRACTICE, "dataflow");
      fireEvent.change(await screen.findByLabelText("API"), { target: { value: "POST /orders, 202 with an order id" } });
      fireEvent.change(screen.getByLabelText("Trade-offs"), { target: { value: "Direct call for the charge, queue for the rest." } });
      fireEvent.click(screen.getByRole("button", { name: "Ask Kojo to grade" }));
      await waitFor(() => expect(mockedGrade).toHaveBeenCalledTimes(1));
      const [conceptId, payload] = mockedGrade.mock.calls[0];
      expect(conceptId).toBe("dataflow");
      expect(Object.keys(payload.sections)).toEqual(["api", "tradeoffs"]);
    });

    it("explains a miss with the scaled pass mark, not 14", async () => {
      mockedGrade.mockResolvedValue({ ...result("borderline", false), maxTotal: 6, passTotal: 4, total: 2 });
      renderPanel(vi.fn(), PRACTICE, "dataflow");
      fireEvent.change(await screen.findByLabelText("API"), { target: { value: "POST /orders, 202 with an order id" } });
      fireEvent.change(screen.getByLabelText("Trade-offs"), { target: { value: "Direct call for the charge, queue for the rest." } });
      fireEvent.click(screen.getByRole("button", { name: "Ask Kojo to grade" }));
      expect(await screen.findByText(/and 4 or more points/)).toBeTruthy();
      expect(screen.getByText("2 of 6")).toBeTruthy();
    });
  });
});
