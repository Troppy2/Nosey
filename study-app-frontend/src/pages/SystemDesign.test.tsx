import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SD_CONCEPTS, SD_UNITS, conceptParts } from "../data/systemDesign";
import SystemDesign from "./SystemDesign";

const settings = { betaMode: true };

vi.mock("../lib/useSettings", () => ({
  useSettings: () => settings,
  SETTINGS_KEYS: {},
}));

vi.mock("../lib/api", () => ({
  getSystemDesignProgress: vi.fn(),
  listSystemDesignCustomTopics: vi.fn(() => Promise.resolve([])),
  listUnitMocks: vi.fn(() => Promise.resolve({ foundations: { done: false, in_progress: false } })),
  startUnitMock: vi.fn(() => Promise.resolve({ id: 7 })),
}));

const { getSystemDesignProgress, listSystemDesignCustomTopics, startUnitMock } = await import("../lib/api");
const mockedProgress = vi.mocked(getSystemDesignProgress);
const mockedCustom = vi.mocked(listSystemDesignCustomTopics);

function renderTrack() {
  return render(
    <MemoryRouter initialEntries={["/system-design"]}>
      <Routes>
        <Route path="/system-design" element={<SystemDesign />} />
        <Route path="/mock-interview/7/sysdesign" element={<div>Unit mock room</div>} />
        <Route path="/leetcode" element={<div>KojoCode landing</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const EMPTY_PROGRESS = { concepts: {} };

beforeEach(() => {
  settings.betaMode = true;
  mockedProgress.mockReset();
  mockedProgress.mockResolvedValue(EMPTY_PROGRESS);
});

afterEach(() => {
  cleanup();
});

describe("SystemDesign track page", () => {
  it("lists custom topics under Your topics", async () => {
    mockedCustom.mockResolvedValueOnce([{ ...SD_CONCEPTS[0], id: "custom-1", title: "Rate limiting" }]);
    renderTrack();
    expect(await screen.findByText("Your topics")).toBeTruthy();
    const link = (await screen.findByText("Rate limiting")).closest("a");
    expect(link?.getAttribute("href")).toBe("/system-design/custom-1");
  });

  it("offers a mock only at the end of units that have one", async () => {
    renderTrack();
    const row = await screen.findByTestId("sd-unit-mock-foundations");
    expect(screen.queryByTestId("sd-unit-mock-interview")).toBeNull();
    fireEvent.click(row);
    expect(await screen.findByText("Unit mock room")).toBeTruthy();
    expect(startUnitMock).toHaveBeenCalledWith("foundations");
  });

  it("hides Your topics when there are none", async () => {
    renderTrack();
    await screen.findByText(SD_CONCEPTS[0].title, { selector: "[data-testid='sd-concept-title']" });
    expect(screen.queryByText("Your topics")).toBeNull();
  });

  it("renders a card per concept in order", async () => {
    renderTrack();
    for (const concept of SD_CONCEPTS) {
      expect(await screen.findByText(concept.title, { selector: "[data-testid='sd-concept-title']" })).toBeTruthy();
    }
    const headings = screen.getAllByTestId("sd-concept-title").map((node) => node.textContent);
    expect(headings).toEqual(SD_CONCEPTS.map((concept) => concept.title));
  });

  it("shows one sub-module chip per part each concept has", async () => {
    renderTrack();
    await screen.findByText(SD_CONCEPTS[0].title, { selector: "[data-testid='sd-concept-title']" });
    for (const concept of SD_CONCEPTS) {
      const chips = screen.getAllByTestId(`sd-chip-${concept.id}`);
      expect(chips).toHaveLength(conceptParts(concept).length);
    }
  });

  it("marks only the sub-modules the server reports as done", async () => {
    mockedProgress.mockResolvedValue({
      concepts: {
        [SD_CONCEPTS[0].id]: {
          notesDone: true,
          videoDone: false,
          visualizerDone: false,
          projectDone: false,
          quizDone: false,
          quizBestScore: null,
          designDone: false,
          designBestScore: null,
          completedAt: null,
        },
      },
    });
    renderTrack();

    await waitFor(() => {
      const chips = screen.getAllByTestId(`sd-chip-${SD_CONCEPTS[0].id}`);
      expect(chips.filter((chip) => chip.dataset.done === "true")).toHaveLength(1);
    });
    const chips = screen.getAllByTestId(`sd-chip-${SD_CONCEPTS[0].id}`);
    expect(chips[0].dataset.done).toBe("true");
    expect(chips.slice(1).every((chip) => chip.dataset.done === "false")).toBe(true);
  });

  it("shows a loading state before progress resolves", () => {
    let resolve: (value: typeof EMPTY_PROGRESS) => void = () => {};
    mockedProgress.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderTrack();
    expect(screen.getByTestId("sd-track-loading")).toBeTruthy();
    resolve(EMPTY_PROGRESS);
  });

  it("shows the error detail when progress fails", async () => {
    mockedProgress.mockRejectedValue(new Error("Could not load your System Design progress."));
    renderTrack();
    expect(await screen.findByText(/Could not load your System Design progress\./)).toBeTruthy();
  });

  it("still renders the track when the progress request fails", async () => {
    mockedProgress.mockRejectedValue(new Error("offline"));
    renderTrack();
    expect(await screen.findByText(SD_CONCEPTS[0].title, { selector: "[data-testid='sd-concept-title']" })).toBeTruthy();
  });

  it("redirects to /leetcode when betaMode is false", async () => {
    settings.betaMode = false;
    renderTrack();
    expect(await screen.findByText("KojoCode landing")).toBeTruthy();
  });
});

const pickUpEntry = {
  notesDone: false,
  videoDone: false,
  visualizerDone: false,
  projectDone: false,
  quizDone: false,
  quizBestScore: null,
  designDone: false,
  designBestScore: null,
  completedAt: null,
};

describe("SystemDesign track layout", () => {
  it("uses the app's back control rather than a stray text link", async () => {
    renderTrack();
    const back = await screen.findByLabelText(/back to kojocode/i);
    expect(back.getAttribute("href")).toBe("/leetcode");
    expect(back.classList.contains("flash-back-btn")).toBe(true);
  });

  it("frames the page with the shared page-narrow width", async () => {
    const { container } = renderTrack();
    await screen.findByText(SD_CONCEPTS[0].title, { selector: "[data-testid='sd-concept-title']" });
    const root = container.querySelector(".sd-page") as HTMLElement;
    expect(root.classList.contains("page")).toBe(true);
    expect(root.classList.contains("page-narrow")).toBe(true);
  });

  it("names the next sub-module on each card", async () => {
    mockedProgress.mockResolvedValue({
      concepts: {
        [SD_CONCEPTS[0].id]: {
          notesDone: true,
          videoDone: false,
          visualizerDone: false,
          projectDone: false,
          quizDone: false,
          quizBestScore: null,
          designDone: false,
          designBestScore: null,
          completedAt: null,
        },
      },
    });
    renderTrack();
    expect(await screen.findByText(/continue with video/i)).toBeTruthy();
  });

  it("offers the topic under way first, and links straight to its next part", async () => {
    const later = SD_CONCEPTS[SD_CONCEPTS.length - 1];
    mockedProgress.mockResolvedValue({
      concepts: { [later.id]: { ...pickUpEntry, notesDone: true } },
    });
    renderTrack();
    const bar = await screen.findByTestId("sd-pickup");
    expect(bar.textContent).toContain("Pick up where you left off");
    expect(bar.textContent).toContain(later.title);
    expect(bar.querySelector("a")!.getAttribute("href")).toBe(`/system-design/${later.id}?part=video`);
  });

  it("offers the first topic to someone who has not started", async () => {
    renderTrack();
    const bar = await screen.findByTestId("sd-pickup");
    expect(bar.textContent).toContain("Start here");
    expect(bar.textContent).toContain("Start with notes");
  });

  it("counts progress in words rather than only a bar", async () => {
    renderTrack();
    expect((await screen.findAllByText(/0 of 6 done/i)).length).toBeGreaterThan(0);
  });
});

describe("units", () => {
  it("shows every unit in order, including ones not written yet", async () => {
    renderTrack();
    await screen.findByText(SD_CONCEPTS[0].title, { selector: "[data-testid='sd-concept-title']" });
    const headings = SD_UNITS.map((unit) => screen.getByRole("heading", { name: unit.title }));
    expect(headings).toHaveLength(SD_UNITS.length);
    for (let i = 1; i < headings.length; i += 1) {
      // DOCUMENT_POSITION_FOLLOWING
      expect(headings[i - 1].compareDocumentPosition(headings[i]) & 4).toBe(4);
    }
  });

  it("files each module under its own unit", async () => {
    renderTrack();
    for (const concept of SD_CONCEPTS) {
      const card = await screen.findByText(concept.title, { selector: "[data-testid='sd-concept-title']" });
      expect(card.closest(`[data-testid="sd-unit-${concept.unit}"]`)).toBeTruthy();
    }
  });

  it("marks an unwritten unit as pending, naming the unit before it", async () => {
    renderTrack();
    await screen.findByText(SD_CONCEPTS[0].title, { selector: "[data-testid='sd-concept-title']" });
    const empty = SD_UNITS.filter(
      (unit) => unit.number !== null && unit.number > 0 && !SD_CONCEPTS.some((c) => c.unit === unit.id),
    );
    for (const unit of empty) {
      expect(screen.getByTestId(`sd-unit-pending-${unit.id}`).textContent).toContain(
        `Unit ${(unit.number ?? 0) - 1}`,
      );
    }
  });
});
