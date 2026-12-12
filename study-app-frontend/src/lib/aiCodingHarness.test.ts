// @ts-nocheck
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { buildUnittestAdapter } from "./aiCodingHarness";
import { parseTestResults } from "./sdHarness";

type BankTask = {
  id: string;
  files: Array<{ name: string; content: string }>;
  tests: string;
};

function runAdapterInPython(task: BankTask): ReturnType<typeof parseTestResults> {
  const dir = mkdtempSync(join(tmpdir(), "aicoding-"));
  try {
    for (const f of task.files) {
      writeFileSync(join(dir, f.name), f.content, "utf-8");
    }
    writeFileSync(join(dir, "test_task.py"), task.tests, "utf-8");
    writeFileSync(join(dir, "_runner.py"), buildUnittestAdapter("test_task"), "utf-8");
    const out = execFileSync(
      "python",
      ["-c", "import json, _runner; print(json.dumps(_runner.run_tests()))"],
      { cwd: dir, encoding: "utf-8" },
    );
    return parseTestResults(JSON.parse(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("aiCodingHarness", () => {
  it("runs unittest files for real against both task banks and returns parseTestResults shape", () => {
    const bankPath = resolve(__dirname, "../../../study-app-backend/src/data/mock_ai_tasks.json");
    const bank = JSON.parse(readFileSync(bankPath, "utf-8")) as BankTask[];
    expect(bank.length).toBe(2);

    for (const task of bank) {
      const parsed = runAdapterInPython(task);
      expect(parsed.error).toBeUndefined();
      expect(parsed.cases.length).toBeGreaterThan(0);
      expect(parsed.cases.some((c) => !c.passed)).toBe(true);
    }
  });
});
