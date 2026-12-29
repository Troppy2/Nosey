import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import TakeTest from "./TakeTest";

vi.mock("../components/MarkdownContent", () => ({
  MarkdownContent: ({ content }: { content: string }) => <p>{content}</p>,
}));

vi.mock("../lib/api", () => ({
  fetchTest: async () => ({
    id: 1,
    title: "Practice",
    test_type: "MCQ",
    questions: [{
      id: 7,
      type: "MCQ",
      question_text: "Choose a color",
      options: [{ id: 11, text: "Red" }, { id: 12, text: "Blue" }],
    }],
  }),
  getDraftAttempt: async () => null,
  getStoredUser: () => null,
  saveDraftAttempt: vi.fn(),
  saveDraftAttemptOnExit: vi.fn(),
  scopeKey: (key: string) => key,
}));

async function renderTest() {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  render(
    <MemoryRouter initialEntries={["/test/1"]}>
      <Routes>
        <Route path="/test/:testId" element={<TakeTest />} />
      </Routes>
    </MemoryRouter>,
  );
  return {
    red: await screen.findByRole<HTMLButtonElement>("button", { name: /Red/ }),
    blue: screen.getByRole<HTMLButtonElement>("button", { name: /Blue/ }),
    crossRed: screen.getAllByTitle("Cross out this option")[0],
    submit: screen.getByRole<HTMLButtonElement>("button", { name: "Submit" }),
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MCQ crossouts", () => {
  it("clears the selected answer and leaves it blank when restored", async () => {
    const { red, crossRed, submit } = await renderTest();
    fireEvent.click(red);
    expect(submit.disabled).toBe(false);
    fireEvent.click(crossRed);
    expect(submit.disabled).toBe(true);
    expect(red.classList.contains("selected")).toBe(false);
    fireEvent.click(screen.getByTitle("Restore this option"));
    expect(submit.disabled).toBe(true);
    fireEvent.click(red);
    expect(submit.disabled).toBe(false);
  });

  it("keeps another answer selected when a crossed option is clicked", async () => {
    const { red, blue, crossRed } = await renderTest();
    fireEvent.click(blue);
    fireEvent.click(crossRed);
    expect(red.disabled).toBe(true);
    fireEvent.click(red);
    expect(blue.classList.contains("selected")).toBe(true);
  });

  it("ignores the letter shortcut until the option is restored", async () => {
    const { red, crossRed, submit } = await renderTest();
    fireEvent.click(crossRed);
    fireEvent.keyDown(window, { key: "a" });
    expect(submit.disabled).toBe(true);
    fireEvent.click(crossRed);
    fireEvent.keyDown(window, { key: "A" });
    expect(red.classList.contains("selected")).toBe(true);
  });
});
