import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { declineLectureTopic, fetchLectureQueue, markLectureTopicReady } from "../lib/api";
import { toast } from "../lib/toast";
import { AdminLectureRequests } from "./AdminLectureRequests";

vi.mock("../lib/api", () => ({ declineLectureTopic: vi.fn(), fetchLectureQueue: vi.fn(), markLectureTopicReady: vi.fn() }));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const lectures = [{ slug: "sweep-line", title: "Sweep line" }, { slug: "bfs", title: "Breadth-first search" }];
const sweep = { request_id: 2, topic: "Sweep Line Algorithm", asked_by: 3, first_asked: new Date().toISOString() };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchLectureQueue).mockResolvedValueOnce({ topics: [sweep], lectures }).mockResolvedValue({ topics: [], lectures });
});
afterEach(cleanup);

it("suggests the lecture that matches and marks everyone's request ready", async () => {
  vi.mocked(markLectureTopicReady).mockResolvedValue({ answered: 3 });
  render(<AdminLectureRequests />);
  expect(await screen.findByText(/3 people, first asked today\. Matches a lecture you already have/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Mark as ready" }));
  await waitFor(() => expect(markLectureTopicReady).toHaveBeenCalledWith(2, "sweep-line"));
  expect(await screen.findByText("Nothing waiting. New requests show up here.")).toBeTruthy();
});

it("needs a reason to decline, and keeps it when saving fails", async () => {
  vi.mocked(declineLectureTopic).mockRejectedValueOnce(new Error("Offline"));
  render(<AdminLectureRequests />);
  fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
  const send = screen.getByRole("button", { name: "Decline request" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  const reason = screen.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(reason, { target: { value: "Too rare in interviews." } });
  fireEvent.click(send);
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(declineLectureTopic).toHaveBeenCalledWith(2, "Too rare in interviews.");
  expect(reason.value).toBe("Too rare in interviews.");
});
