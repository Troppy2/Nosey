import { describe, expect, it } from "vitest";

import { LOOP_STAGES, totalLoopMinutes } from "../data/mockInterviewLoop";
import {
  nextStageName,
  nextStageRoute,
  resumeRouteFor,
  shouldSendBoard,
  stageRoute,
  withSysDesignDefault,
  type MockProgress,
} from "./mockInterview";

const ALL = ["resume", "stage1", "stage2", "sysdesign", "stage3"];

function progress(extra: Partial<MockProgress>): MockProgress {
  return { sessionId: 7, company: "google", selectedStages: ALL, updatedAt: 0, ...extra };
}

describe("loop order", () => {
  it("puts system design between technical and behavioral, 45 minutes", () => {
    expect(LOOP_STAGES.map((s) => s.key)).toEqual(ALL);
    expect(totalLoopMinutes(["sysdesign"])).toBe(45);
  });

  it("moves to the next chosen stage, then the debrief", () => {
    expect(nextStageRoute(7, ALL, "stage2")).toBe("/mock-interview/7/sysdesign");
    expect(nextStageRoute(7, ["stage2", "stage3"], "stage2")).toBe("/mock-interview/7/stage3");
    expect(nextStageRoute(7, ["stage1", "stage2"], "stage2")).toBe("/mock-interview/7/summary");
    expect(nextStageName(ALL, "stage2")).toBe("the system design round");
    expect(nextStageName(ALL, "stage3")).toBe("your debrief");
    expect(stageRoute(7, "summary")).toBe("/mock-interview/7/summary");
  });
});

describe("resuming a run", () => {
  const done = {
    resume: { inputText: "", fileName: null, result: null, completed: true },
    stage1: { problems: [], questions: [], currentIdx: 0, submitted: true },
    stage2: { messages: [], codingProblem: null, code: "", codeFeedback: null, submitted: true },
  };

  it("opens the first unfinished stage", () => {
    expect(resumeRouteFor(progress({}))).toBe("/mock-interview/7/resume");
    expect(resumeRouteFor(progress(done))).toBe("/mock-interview/7/sysdesign");
  });

  it("goes past a graded design round", () => {
    const sysdesign = { messages: [], sections: {}, pad: "", submitted: true };
    expect(resumeRouteFor(progress({ ...done, sysdesign }))).toBe("/mock-interview/7/stage3");
    expect(
      resumeRouteFor(progress({ ...done, sysdesign, stage3: { messages: [], isDone: true } })),
    ).toBe("/mock-interview/7/summary");
  });
});

describe("the system design default", () => {
  it("is off for intern and junior, on for mid and senior, in loop order", () => {
    const base = ["resume", "stage1", "stage2", "stage3"];
    expect(withSysDesignDefault(base, "mid")).toEqual(ALL);
    expect(withSysDesignDefault(base, "senior")).toEqual(ALL);
    expect(withSysDesignDefault(ALL, "intern")).toEqual(base);
    expect(withSysDesignDefault(ALL, "junior")).toEqual(base);
  });
});

describe("when the drawing is sent", () => {
  it("only during the design phases, and only when it changed", () => {
    expect(shouldSendBoard("high_level", "abc", "")).toBe(true);
    expect(shouldSendBoard("deep_dive", "abcd", "abc")).toBe(true);
    expect(shouldSendBoard("deep_dive", "abc", "abc")).toBe(false);
    expect(shouldSendBoard("requirements", "abc", "")).toBe(false);
    expect(shouldSendBoard("high_level", "", "")).toBe(false);
  });
});
