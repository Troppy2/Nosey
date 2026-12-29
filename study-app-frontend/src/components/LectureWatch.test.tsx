import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchLecture, markLectureAnswerSeen } from "../lib/api";
import { toast } from "../lib/toast";
import type { LectureResponse } from "../lib/types";
import { annotatedCode } from "./LecturePlayer";
import { LectureWatch } from "./LectureWatch";

vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  fetchLecture: vi.fn(),
  markLectureAnswerSeen: vi.fn(),
  recordLectureAudio: vi.fn(),
}));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const data: LectureResponse = {
  slug: "prefix-sum", title: "Prefix sums", category: "arrays", summary: "Use running totals.", source: "curated",
  problem_slug: "subarray-sum-equals-k", problem_title: "Subarray Sum Equals K",
  practice: [
    { slug: "range-sum", title: "Range Sum Query", difficulty: "Easy" },
    { slug: "contiguous-array", title: "Contiguous Array", difficulty: "Medium" },
  ],
  lecture: {
    title: "Prefix sums", summary: "Use running totals.",
    theory: [{ point: "Running total", say: "Keep the sum so far." }], theory_frames: [],
    signals: [{ signal: "Many range sums", example: "sum of nums[i..j]", say: "Ranges are a clue." }],
    template: [{ line: "total = 0", say: "Start at zero." }],
    problem_intro: [{ point: "Count subarrays", say: "They can overlap." }], frames: [],
    code: [{ line: "return count", say: "Done." }],
    time_complexity: "O(n)", space_complexity: "O(n)", complexity_say: "Linear.",
  },
};
const labels = new Map([["arrays", "Arrays & strings"]]);

function show(over: Partial<Parameters<typeof LectureWatch>[0]> = {}) {
  const props = { slug: "prefix-sum", categoryLabels: labels, solved: { "range-sum": true }, onBack: vi.fn(), onTryProblem: vi.fn(() => true), ...over };
  render(<MemoryRouter><LectureWatch {...props} /></MemoryRouter>);
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
  const saved = new Map([["nosey_walkthrough_voice", "browser"]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  vi.mocked(fetchLecture).mockResolvedValue(structuredClone(data));
  vi.mocked(markLectureAnswerSeen).mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the topic's practice questions with what is solved, and opens one", async () => {
  const props = show();
  const practice = within(await screen.findByRole("complementary", { name: "Practice questions" }));
  expect(practice.getByText("1 of 3 solved")).toBeTruthy();
  expect(practice.getByRole("button", { name: /Solved.*Range Sum Query.*Easy/ })).toBeTruthy();
  fireEvent.click(practice.getByRole("button", { name: /Contiguous Array/ }));
  expect(props.onTryProblem).toHaveBeenCalledWith("contiguous-array");
  fireEvent.click(practice.getByRole("button", { name: "Try it yourself" }));
  expect(props.onTryProblem).toHaveBeenCalledWith("subarray-sum-equals-k");
});

it("says so when a problem is not in the library", async () => {
  show({ onTryProblem: () => false });
  fireEvent.click(await screen.findByRole("button", { name: "Try it yourself" }));
  expect(toast.error).toHaveBeenCalled();
});

it("goes back to the lecture's topic", async () => {
  const props = show();
  fireEvent.click(await screen.findByRole("button", { name: "Arrays & strings lectures" }));
  expect(props.onBack).toHaveBeenCalledWith("arrays");
});

it("opening the lecture someone asked for counts as reading the answer", async () => {
  show();
  await waitFor(() => expect(markLectureAnswerSeen).toHaveBeenCalledWith({ lecture_slug: "prefix-sum" }));
});

it("moves the notes along with the chapter", async () => {
  show();
  const chapters = within(await screen.findByRole("group", { name: "Chapters" }));
  expect(screen.getByRole("heading", { name: "Key ideas" })).toBeTruthy();
  fireEvent.click(chapters.getByRole("button", { name: /When to use it|Signs|Spot/ }));
  expect(screen.getByRole("heading", { name: "Signs to look for" })).toBeTruthy();
  fireEvent.click(chapters.getByRole("button", { name: /Solve it/ }));
  expect(screen.getByRole("heading", { name: "Subarray Sum Equals K" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /play/i })).toHaveLength(2); // the seek bar's, and playback speed
});

it("offers a retry when the lecture can't be opened", async () => {
  vi.mocked(fetchLecture).mockRejectedValueOnce(new Error("Lecture not found"));
  show();
  await screen.findByText("Lecture not found");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Prefix sums" })).toBeTruthy();
});

it("writes only short remarks beside the template", () => {
  expect(annotatedCode([
    { line: "total = 0", say: "Start at zero. Then go." },
    { line: "", say: "Blank." },
    { line: "x = 1", say: `${"long ".repeat(20)}.` },
  ])).toBe("total = 0  # Start at zero.\n\nx = 1");
});

it("still opens when the backend is older than the page and sends no practice list", async () => {
  const older = structuredClone(data);
  delete (older as Partial<LectureResponse>).practice;
  vi.mocked(fetchLecture).mockResolvedValue(older);
  show();
  expect(await screen.findByRole("heading", { level: 1, name: "Prefix sums" })).toBeTruthy();
  expect(screen.getByText("0 of 1 solved")).toBeTruthy();
});
