import { expect, it } from "vitest";
import { submissionHistory } from "./EditorSubmissions";
import type { LCSubmissionSummary } from "../lib/types";

const sub = (id: number, runId: number, at: string): LCSubmissionSummary => ({
  id,
  test_run_id: runId,
  passed: false,
  verdict: "Wrong answer",
  cases_passed: 1,
  cases_total: 2,
  runtime_ms: 3.4,
  elapsed_ms: null,
  created_at: at,
  has_feedback: true,
});
const record = (at: string) => ({ at, result: { ok: false, output: "Some tests failed." }, feedback: "Old note" });

it("lists saved submissions and only the runs logged before them as legacy rows", () => {
  const subs = [sub(2, 12, "2026-12-16T10:05:00"), sub(1, 11, "2026-12-16T10:00:00")];
  const runs = [
    { id: 12, passed: false, run_at: "2026-12-16T10:05:00" },
    { id: 11, passed: false, run_at: "2026-12-16T10:00:00" },
    { id: 10, passed: false, run_at: "2026-12-15T09:00:00" },
  ];
  // The local copy of a saved submit must not pair with an older legacy run.
  const records = [record("2026-12-16T10:04:59.500Z"), record("2026-12-15T09:00:01.000Z")];
  const { legacy, matched } = submissionHistory(subs, runs, records);
  expect(legacy.map((run) => run.id)).toEqual([10]);
  expect(matched.get(10)?.at).toBe("2026-12-15T09:00:01.000Z");
});

it("treats every run as legacy before anything is saved on the server", () => {
  const runs = [{ id: 5, passed: true, run_at: "2026-12-01T08:00:00" }];
  const { legacy, matched } = submissionHistory([], runs, []);
  expect(legacy).toEqual(runs);
  expect(matched.size).toBe(0);
});
