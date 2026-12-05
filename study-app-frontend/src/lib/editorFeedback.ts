import type { RunnerErrorInfo } from "./pyodideRunner";

/** Keep Python's user-facing diagnosis without leaking the harness or its traceback. */
export function editorRunError(error?: string): string | undefined {
  if (!error) return undefined;
  if (error.includes("needs a top-level function") || error.includes("No callable method"))
    return "Add a top-level function or a method in class Solution that matches the problem's inputs.";
  if (/timeout|time limit|timed out/i.test(error))
    return "Your code took too long. Check for an infinite loop or try a smaller test case.";
  const diagnosis = error.trim().split("\n").reverse().find((line) =>
    /^[A-Za-z]*(Error|Exception|Interrupt|Iteration):/.test(line.trim()),
  );
  return diagnosis?.trim() ?? "Could not run this code. Check your function and inputs, then try again.";
}

/** LeetCode's names for why a run stopped. */
export function errorTitle(info: RunnerErrorInfo): string {
  if (info.kind === "syntax") return "Syntax error";
  if (info.kind === "timeout") return "Time limit exceeded";
  if (info.kind === "setup") return "Could not run your code";
  return "Runtime error";
}

/** The line Python printed, as the learner would see it in a terminal. */
export function errorMessage(info: RunnerErrorInfo): string {
  if (info.kind === "timeout") return "Your code ran for more than 5 seconds.";
  if (info.kind === "setup") return editorRunError(info.type + ": " + info.message) ?? info.message;
  return info.message ? info.type + ": " + info.message : info.type;
}

/** A plain reading of the most common Python errors, so a beginner knows where to look. */
export function errorHint(info: RunnerErrorInfo): string | null {
  const message = info.message;
  if (info.kind === "timeout") return "Look for a loop whose condition never becomes false, or a pointer that never moves.";
  if (info.kind === "setup") return null;
  if (info.kind === "syntax") {
    if (/never closed|unmatched|does not match/.test(message)) return "A bracket or quote is not closed. The real mistake is often on the line above.";
    if (/expected ':'/.test(message)) return "Lines starting with if, for, while, def and class end with a colon.";
    if (/indent/i.test(message)) return "Python reads blocks by indentation. Line this up with the block it belongs to.";
    return "Python could not read this line, so nothing ran.";
  }
  switch (info.type) {
    case "IndexError": return "An index went past the end of a list or string. Check loop bounds and empty inputs.";
    case "KeyError": return "A dictionary lookup used a key that is not there. Try .get() or check with `in` first.";
    case "NameError": return "A name is used before it is defined, or it is misspelled.";
    case "UnboundLocalError": return "A variable is read before it gets a value in this function.";
    case "AttributeError":
      return /NoneType/.test(message)
        ? "Something is None here. Check that a node or value exists before using it."
        : "This object does not have that attribute or method.";
    case "TypeError":
      return /NoneType/.test(message)
        ? "Something is None here. A function may be missing a return."
        : "A value has the wrong type for this operation.";
    case "ZeroDivisionError": return "This divides by zero. Guard the case where the divisor is 0.";
    case "RecursionError": return "The recursion never stops. Check your base case.";
    case "ValueError": return "A value has the right type but cannot be used here.";
    default: return null;
  }
}
