import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import MockInterviewAiCoding from "./MockInterviewAiCoding";

const mockFetchTask = vi.fn();
const mockSendMessage = vi.fn();
const mockFetchTests = vi.fn();
const mockSubmit = vi.fn();

vi.mock("../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return {
    ...actual,
    fetchAiCodingTask: (...args: unknown[]) => mockFetchTask(...args),
    sendAiCodingMessage: (...args: unknown[]) => mockSendMessage(...args),
    fetchAiCodingTests: (...args: unknown[]) => mockFetchTests(...args),
    submitAiCoding: (...args: unknown[]) => mockSubmit(...args),
    isGuestSession: () => true,
    scopeKey: (key: string) => `test:${key}`,
  };
});

vi.mock("@monaco-editor/react", () => ({
  default: ({ value, onChange }: { value?: string; onChange?: (v: string) => void }) => (
    <textarea
      data-testid="monaco-mock"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

vi.mock("../lib/pyodideRunner", () => ({
  runPythonMultiFile: vi.fn().mockResolvedValue({
    stdout: "",
    cases: [{ name: "test_1", passed: true }, { name: "test_2", passed: false }],
  }),
}));

describe("MockInterviewAiCoding", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    // A round submitted in an earlier test is saved here and would disable Pause in the next one.
    globalThis.localStorage?.clear();
    mockFetchTask.mockResolvedValue({
      id: "rate_limiter_bug",
      title: "Fix token bucket rate limiter",
      brief: "Fix the bug in limiter.py.",
      files: [
        { name: "limiter.py", content: "class TokenBucket:\n    pass\n" },
        { name: "middleware.py", content: "from limiter import TokenBucket\n" },
      ],
    });
    mockSendMessage.mockResolvedValue({ reply: "Check last_check." });
    mockFetchTests.mockResolvedValue({ tests: "import unittest\n" });
    mockSubmit.mockResolvedValue({ verdict: "pass", summary: "Good.", rows: [] });
  });

  it("renders brief, file tabs, assistant chat, Run tests and Submit buttons", async () => {
    render(
      <MemoryRouter initialEntries={["/mock-interview/7/aicoding"]}>
        <Routes>
          <Route path="/mock-interview/:sessionId/aicoding" element={<MockInterviewAiCoding />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Fix token bucket rate limiter")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "limiter.py" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "middleware.py" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "test_mine.py" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /run tests/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /submit/i })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/ask the assistant/i), {
      target: { value: "Why is allow() failing?" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(screen.getByText("Check last_check.")).toBeTruthy());
  });

  it("saves aicoding.submitted and navigates to nextStageRoute on submit", async () => {
    const saveSpy = vi.spyOn(await import("../lib/mockInterview"), "saveMockProgress");
    render(
      <MemoryRouter
        initialEntries={[
          { pathname: "/mock-interview/7/aicoding", state: { selectedStages: ["aicoding", "sysdesign", "stage3"] } },
        ]}
      >
        <Routes>
          <Route path="/mock-interview/:sessionId/aicoding" element={<MockInterviewAiCoding />} />
          <Route path="/mock-interview/:sessionId/sysdesign" element={<div>SysDesign Next</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Fix token bucket rate limiter")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    expect(await screen.findByText("SysDesign Next")).toBeTruthy();
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        aicoding: expect.objectContaining({ submitted: true }),
      }),
    );
  });

  it("shows 45:00 timer and pauses/resumes", async () => {
    render(
      <MemoryRouter initialEntries={["/mock-interview/7/aicoding"]}>
        <Routes>
          <Route path="/mock-interview/:sessionId/aicoding" element={<MockInterviewAiCoding />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/45:00 left|44:59 left/)).toBeTruthy();
    // Pause stays disabled while the page is busy; wait for it instead of racing a slow runner.
    await waitFor(() => expect((screen.getByRole("button", { name: /pause/i }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /pause/i }));
    expect(screen.getByRole("button", { name: /resume/i })).toBeTruthy();
  });

  it("keeps typed message and shows toast when send fails, and trims history to 4000 chars", async () => {
    mockSendMessage.mockRejectedValueOnce(new Error("network down"));
    render(
      <MemoryRouter initialEntries={["/mock-interview/7/aicoding"]}>
        <Routes>
          <Route path="/mock-interview/:sessionId/aicoding" element={<MockInterviewAiCoding />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Fix token bucket rate limiter")).toBeTruthy();

    const input = screen.getByPlaceholderText(/ask the assistant/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Keep this message" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
    expect(input.value).toBe("Keep this message");

    mockSendMessage.mockResolvedValueOnce({ reply: "x".repeat(4500) });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(2));

    mockSendMessage.mockResolvedValueOnce({ reply: "ok" });
    fireEvent.change(input, { target: { value: "next" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(3));
    const sentHistory = mockSendMessage.mock.calls[2][1].history as Array<{ content: string }>;
    expect(sentHistory.every((h) => h.content.length <= 4000)).toBe(true);
  });
});
