import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SD_RUBRIC } from "../data/systemDesign/rubric";
import MockInterviewSysDesign from "./MockInterviewSysDesign";

vi.mock("../lib/api", () => ({
  fetchSysDesignPrompt: vi.fn(),
  sendSysDesignMessage: vi.fn(),
  submitSysDesign: vi.fn(),
  scopeKey: (key: string) => `test:${key}`,
  isGuestSession: () => true,
}));
vi.mock("../components/MockProgressGate", () => ({
  MockProgressGate: ({ render: renderPage }: { render: (stored: null) => ReactNode }) => <>{renderPage(null)}</>,
}));
vi.mock("../components/VoiceStart", () => ({
  VoiceStartCard: ({ onStart }: { onStart: () => void }) => (
    <button type="button" onClick={onStart}>
      Start
    </button>
  ),
}));
vi.mock("../components/VoiceRoom", () => ({
  VoiceRoom: (props: {
    messages: { content: string }[];
    workspace: ReactNode;
    headerExtra: ReactNode;
    onSend: (text: string) => void;
    done: boolean;
    doneAction: ReactNode;
  }) => (
    <div>
      {props.messages.map((m, i) => (
        <p key={i}>{m.content}</p>
      ))}
      <button type="button" onClick={() => props.onSend("My answer")}>
        Answer
      </button>
      {props.headerExtra}
      {props.done ? props.doneAction : null}
      {props.workspace}
    </div>
  ),
}));
vi.mock("../lib/voice", () => ({
  useInterviewerVoice: () => ({ speak: vi.fn(), stop: vi.fn(), speaking: false, blocked: false, muted: false, setMuted: vi.fn() }),
}));
vi.mock("../components/ScratchPad", () => ({
  ScratchPadBoard: ({ onChange }: { onChange: (data: unknown) => void }) => (
    <button type="button" onClick={() => onChange({ version: 1, strokes: [{ points: [] }] })}>
      Draw a box
    </button>
  ),
  emptyScratchPad: () => ({ version: 1, strokes: [] }),
  parseScratchPadJson: () => ({ version: 1, strokes: [] }),
  serializeScratchPad: (d: { strokes: unknown[] }) => (d.strokes.length ? `strokes:${d.strokes.length}` : ""),
  exportScratchPadPng: (d: { strokes: unknown[] }) => (d.strokes.length ? "PNGDATA" : null),
}));

const api = await import("../lib/api");
const mockedPrompt = vi.mocked(api.fetchSysDesignPrompt);
const mockedTurn = vi.mocked(api.sendSysDesignMessage);
const mockedSubmit = vi.mocked(api.submitSysDesign);

function turn(extra: Partial<Awaited<ReturnType<typeof api.sendSysDesignMessage>>> = {}) {
  return { reply: "What are the requirements?", is_done: false, covered_goals: [], followups_on_current: 0, saw_drawing: false, ...extra };
}

async function startRound() {
  render(
    <MemoryRouter initialEntries={["/mock-interview/7/sysdesign"]}>
      <Routes>
        <Route path="/mock-interview/:sessionId/sysdesign" element={<MockInterviewSysDesign />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  await screen.findByText("What are the requirements?");
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  mockedPrompt.mockReset().mockResolvedValue({ id: "chat", title: "Chat application", prompt: "Design a chat app.", scope: "500M users." });
  mockedTurn.mockReset().mockResolvedValue(turn());
  mockedSubmit.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("system design round", () => {
  it("runs a unit mock for 25 minutes and gives notes without a verdict", async () => {
    mockedPrompt.mockResolvedValue({ id: "rate-limiter", title: "Rate limiter", prompt: "Design one.", scope: "", unit: "foundations" });
    mockedSubmit.mockResolvedValue({
      feedback: "Good start.", verdict: "needs_work", total: 4, max_total: 24, passed: false,
      rows: SD_RUBRIC.map((row) => ({ id: row.id, label: row.label, verdict: "needs_work" as const, note: "Say more." })),
    });
    await startRound();
    expect(screen.getByText(/^2[45]:\d\d left$/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "End round" }));
    fireEvent.click(screen.getByRole("button", { name: "End and get feedback?" }));
    expect(await screen.findByText("Good start.")).toBeTruthy();
    expect(screen.queryByText("Needs work")).toBeNull();
    expect(screen.queryByText(/Not passed/)).toBeNull();
    expect(screen.getByText("Watch a solution")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to System Design" })).toBeTruthy();
  });

  it("opens the whiteboard in full screen and Escape closes it", async () => {
    const running: { onfinish?: () => void }[] = [];
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(() => {
      const animation: { onfinish?: () => void; cancel: () => void } = { cancel: () => {} };
      running.push(animation);
      return animation as unknown as Animation;
    });
    await startRound();
    const board = screen.getByRole("region", { name: "Whiteboard" });
    const pad = screen.getByRole("button", { name: "Draw a box" });
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    expect(board.className).toContain("sysd-board--full");
    expect(screen.getByRole("button", { name: "Draw a box" })).toBe(pad);
    fireEvent.keyDown(window, { key: "Escape" });
    // Still covering the room while it shrinks back.
    expect(board.className).toContain("sysd-board--full");
    act(() => running[running.length - 1].onfinish?.());
    animate.mockRestore();
    expect(board.className).not.toContain("sysd-board--full");
  });

  it("resizes the notes from the keyboard and remembers it", async () => {
    await startRound();
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize notes and whiteboard" }), { key: "ArrowLeft" });
    expect(localStorage.getItem("test:nosey_mock_sd_notes_pct")).toBe("36");
  });

  it("shows the problem and Kojo's opening question", async () => {
    await startRound();
    expect(screen.getByRole("heading", { name: "Chat application" })).toBeTruthy();
    expect(mockedTurn.mock.calls[0][1].message).toBeNull();
  });

  it("sends the drawing only when asked, with the typed notes", async () => {
    await startRound();
    fireEvent.click(screen.getByRole("button", { name: "Draw a box" }));
    fireEvent.change(screen.getByLabelText("Requirements"), { target: { value: "Send messages." } });

    fireEvent.click(screen.getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(mockedTurn).toHaveBeenCalledTimes(2));
    const plain = mockedTurn.mock.calls[1][1];
    expect(plain.imageB64).toBeFalsy();
    expect(plain.sections.requirements).toBe("Send messages.");

    await waitFor(() => expect((screen.getByRole("button", { name: "Take a look" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Take a look" }));
    await waitFor(() => expect(mockedTurn).toHaveBeenCalledTimes(3));
    const look = mockedTurn.mock.calls[2][1];
    expect(look.event).toBe("take_a_look");
    expect(look.imageB64).toBe("PNGDATA");
    expect(look.message).toBeNull();
  });

  it("grades the round and shows every rubric row", async () => {
    await startRound();
    mockedSubmit.mockResolvedValue({
      feedback: "Solid design.",
      verdict: "pass",
      rows: SD_RUBRIC.map((r) => ({ id: r.id, label: r.label, verdict: "pass", note: `${r.label} note` })),
      total: 16,
      max_total: 24,
      passed: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "End round" }));
    fireEvent.click(screen.getByRole("button", { name: "End and grade?" }));
    await screen.findByText("16 of 24");
    for (const row of SD_RUBRIC) expect(screen.getByText(`${row.label} note`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });
});
