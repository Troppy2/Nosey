import { expect, it } from "vitest";
import { editorRunError } from "./editorFeedback";
it("hides runner internals while retaining Python diagnoses", () => {
  expect(editorRunError('Traceback (most recent call last):\n  File "<exec>", line 198\nNameError: name x is not defined')).toBe('NameError: name x is not defined');
  expect(editorRunError('ValueError: To run, your code needs a top-level function or a class Solution.')).toContain('Add a top-level function');
  expect(editorRunError('Internal pyodide transport failed')).not.toContain('pyodide');
  expect(editorRunError()).toBeUndefined();
});

import { errorHint, errorMessage, errorTitle } from "./editorFeedback";
const info = (over: object) => ({ kind: "runtime" as const, type: "IndexError", message: "list index out of range", line: 7, source: "x = a[i]", case: "Official 1", stdout: "", ...over });
it("names the error like LeetCode and explains common Python errors", () => {
  expect(errorTitle(info({}))).toBe("Runtime error");
  expect(errorTitle(info({ kind: "syntax" }))).toBe("Syntax error");
  expect(errorTitle(info({ kind: "timeout" }))).toBe("Time limit exceeded");
  expect(errorMessage(info({}))).toBe("IndexError: list index out of range");
  expect(errorHint(info({}))).toMatch(/past the end/);
  expect(errorHint(info({ type: "AttributeError", message: "'NoneType' object has no attribute 'next'" }))).toMatch(/None/);
  expect(errorHint(info({ kind: "syntax", type: "SyntaxError", message: "'(' was never closed" }))).toMatch(/not closed/);
  expect(errorMessage(info({ kind: "setup", type: "ValueError", message: "To run, your code needs a top-level function or a class Solution." }))).toContain("Add a top-level function");
});
