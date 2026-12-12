import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import MockInterviewSummary from "./MockInterviewSummary";

vi.mock("../lib/api", () => ({
  finishMockInterview: vi.fn(async () => ({
    overall_feedback: "Good loop.",
    hiring_recommendation: "HIRE",
    sysdesign_verdict: "pass",
    sysdesign_rows: [
      { id: "data_model", label: "Data model", verdict: "needs_work", note: "No keys given." },
      { id: "api", label: "API", verdict: "pass", note: "Clear endpoints." },
    ],
    aicoding_verdict: "strong",
    aicoding_rows: [
      { id: "understanding", verdict: "strong", note: "Spotted the bug quickly." },
    ],
    skill_ratings: { system_design: "LEAN HIRE" },
  })),
  scopeKey: (key: string) => `test:${key}`,
  isGuestSession: () => true,
}));
vi.mock("../components/MockProgressGate", () => ({
  MockProgressGate: ({ render: renderPage }: { render: (stored: null) => ReactNode }) => <>{renderPage(null)}</>,
}));

afterEach(cleanup);

describe("debrief with a system design round", () => {
  it("shows the verdict, the rubric rows, the skill and what to revisit", async () => {
    render(
      <MemoryRouter initialEntries={["/mock-interview/7/summary"]}>
        <Routes>
          <Route path="/mock-interview/:sessionId/summary" element={<MockInterviewSummary />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("No keys given.")).toBeTruthy();
    expect(screen.getByText("Clear endpoints.")).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: "System design" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "The interview framework" })).toBeTruthy();
  });

  it("shows the assisted coding verdict and rubric rows", async () => {
    render(
      <MemoryRouter initialEntries={["/mock-interview/7/summary"]}>
        <Routes>
          <Route path="/mock-interview/:sessionId/summary" element={<MockInterviewSummary />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Spotted the bug quickly.")).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: "Assisted coding" }).length).toBeGreaterThan(0);
  });
});
