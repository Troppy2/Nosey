import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchLectures, markLectureAnswerSeen, requestLecture } from "../lib/api";
import { toast } from "../lib/toast";
import type { LectureListResponse, LectureRequest } from "../lib/types";
import { LectureLibrary } from "./LectureLibrary";

vi.mock("../lib/api", () => ({
  fetchLecture: vi.fn(),
  fetchLectures: vi.fn(),
  markLectureAnswerSeen: vi.fn(),
  requestLecture: vi.fn(),
  recordLectureAudio: vi.fn(),
  scopeKey: (key: string) => key,
}));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const lecture = (slug: string, title: string, category: string, problem: string, ready = true) => ({
  slug, title, category, summary: `All about ${title}.`, problem_slug: slug, problem_title: problem, source: "curated" as const, ready,
});
const request = (over: Partial<LectureRequest>): LectureRequest => ({
  id: 1, topic: "Segment trees", status: "pending", lecture_slug: null, lecture_title: null, reason: null,
  created_at: new Date().toISOString(), unseen: false, ...over,
});
const data: LectureListResponse = {
  lectures: [
    lecture("bfs", "Breadth-first search", "graphs", "Rotting Oranges"),
    lecture("two-pointers", "Two pointers", "arrays", "Valid Palindrome"),
    lecture("sliding-window", "Sliding window", "arrays", "Longest Substring"),
    lecture("dijkstra", "Dijkstra", "graphs", "Network Delay Time", false),
  ],
  requests: [],
  requests_left_today: 2,
};
const labels = new Map([["arrays", "Arrays & strings"], ["graphs", "Graphs"]]);

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}
const show = () => render(<MemoryRouter><LectureLibrary categoryLabels={labels} /><Where /></MemoryRouter>);
const list = (over: Partial<LectureListResponse>) => vi.mocked(fetchLectures).mockResolvedValue({ ...structuredClone(data), ...over });

async function openRequest(topic: string) {
  await screen.findByRole("link", { name: /Two pointers/ });
  fireEvent.click(screen.getByRole("button", { name: "Request a lecture" }));
  fireEvent.change(screen.getByRole("textbox", { name: "What should Kojo teach?" }), { target: { value: topic } });
}

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  list({});
  vi.mocked(markLectureAnswerSeen).mockResolvedValue();
});
afterEach(cleanup);

it("groups recorded lectures by topic, in KojoCode's order, each linking to its own page", async () => {
  show();
  fireEvent.click(await screen.findByRole("link", { name: /Sliding window.*Longest Substring/ }));
  expect(screen.getByTestId("where").textContent).toBe("/leetcode?lecture=sliding-window");
  expect(screen.getAllByRole("region").map((group) => group.getAttribute("aria-label"))).toEqual(["Arrays & strings", "Graphs"]);
  expect(screen.queryByText("Dijkstra")).toBeNull();
});

it("remembers the search for the way back", async () => {
  const first = show();
  await screen.findByRole("link", { name: /Two pointers/ });
  fireEvent.change(screen.getByRole("textbox", { name: "Search lectures" }), { target: { value: "palindrome" } });
  expect(screen.queryByRole("link", { name: /Sliding window/ })).toBeNull();
  first.unmount();
  show();
  expect(await screen.findByRole("link", { name: /Two pointers/ })).toBeTruthy();
  expect((screen.getByRole("textbox", { name: "Search lectures" }) as HTMLInputElement).value).toBe("palindrome");
});

it("turns a search with no result into a request for it", async () => {
  show();
  await screen.findByRole("link", { name: /Two pointers/ });
  fireEvent.change(screen.getByRole("textbox", { name: "Search lectures" }), { target: { value: "Treaps" } });
  fireEvent.click(screen.getByRole("button", { name: "Request it" }));
  expect((screen.getByRole("textbox", { name: "What should Kojo teach?" }) as HTMLInputElement).value).toBe("Treaps");
});

it("retries a failed load", async () => {
  vi.mocked(fetchLectures).mockRejectedValueOnce(new Error("Offline"));
  show();
  await screen.findByText("Offline");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("link", { name: /Two pointers/ })).toBeTruthy();
});

it("puts a ready request at the top with a way to watch it", async () => {
  list({ requests: [request({ topic: "window trick", status: "done", lecture_slug: "sliding-window", lecture_title: "Sliding window", unseen: true })] });
  show();
  await screen.findByText("The lecture you asked for is ready");
  expect(screen.getByRole("link", { name: "Watch" }).getAttribute("href")).toBe("/leetcode?lecture=sliding-window");
});

it("shows why a request was declined until it is dismissed", async () => {
  list({ requests: [request({ id: 9, status: "rejected", reason: "Too rare in interviews.", unseen: true })] });
  show();
  await screen.findByText("Too rare in interviews.");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText("Too rare in interviews.")).toBeNull();
  expect(markLectureAnswerSeen).toHaveBeenCalledWith({ request_id: 9 });
});

it("offers the lecture Kojo already has before sending, and can still be told to ask", async () => {
  vi.mocked(requestLecture).mockResolvedValue(request({ id: 4, topic: "sliding windows" }));
  show();
  await openRequest("sliding windows");
  expect(screen.getByText("Kojo already teaches this")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Watch Sliding window" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Ask for it anyway" }));
  await waitFor(() => expect(requestLecture).toHaveBeenCalledWith("sliding windows", true));
});

it("sends one request for a double press and lists it as requested", async () => {
  let send!: (value: LectureRequest) => void;
  vi.mocked(requestLecture).mockImplementation(() => new Promise((resolve) => { send = resolve; }));
  show();
  await openRequest("Segment trees");
  const form = screen.getByRole("form", { name: "Request a lecture" });
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(requestLecture).toHaveBeenCalledTimes(1);
  expect(requestLecture).toHaveBeenCalledWith("Segment trees", false);
  send(request({ id: 5 }));
  expect(await screen.findByText("Requested")).toBeTruthy();
  expect(screen.getByText("Asked today")).toBeTruthy();
  expect(screen.getByText("1 request left today.")).toBeTruthy();
});

it("does not count asking for the same topic twice", async () => {
  list({ requests: [request({ id: 5 })] });
  vi.mocked(requestLecture).mockResolvedValue(request({ id: 5 }));
  show();
  await openRequest("segment trees");
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() => expect(toast.info).toHaveBeenCalled());
  expect(screen.getAllByText("Segment trees")).toHaveLength(1);
  expect(screen.getByText("2 requests left today.")).toBeTruthy();
});

it("keeps the topic after a failure and stops at the daily limit", async () => {
  vi.mocked(requestLecture).mockRejectedValue(new Error("Try later"));
  show();
  await openRequest("Segment trees");
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Try later");
  expect((screen.getByRole("textbox", { name: "What should Kojo teach?" }) as HTMLInputElement).value).toBe("Segment trees");
  cleanup();

  list({ requests_left_today: 0 });
  show();
  await openRequest("Segment trees");
  expect((screen.getByRole("button", { name: "Send request" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("No requests left today. You get more within 24 hours.")).toBeTruthy();
});

it("gives focus back when the request screen closes", async () => {
  show();
  await openRequest("x");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Request a lecture" })));
});
