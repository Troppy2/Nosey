import { describe, expect, it } from "vitest";
import { importSuggestions } from "./pythonImports";

/** Suggestions with the cursor at the "|" in the code. */
function at(code: string) {
  const lines = code.split("\n");
  const line = lines.findIndex((text) => text.includes("|"));
  const column = lines[line].indexOf("|") + 1;
  lines[line] = lines[line].replace("|", "");
  return importSuggestions(lines, line + 1, column);
}
const labels = (code: string) => at(code).map((item) => item.label);
const pick = (code: string, label: string) => at(code).find((item) => item.label === label);

describe("import lines", () => {
  it("offers whole lines from the first letters", () => {
    expect(labels("f|")).toContain("from collections import defaultdict");
    expect(pick("from coll|", "from collections import deque")).toMatchObject({ startColumn: 1 });
    expect(labels("imp|")).toContain("import heapq");
    expect(labels("import h|")).toContain("import heapq");
  });

  it("offers the module's other names after import", () => {
    expect(labels("from collections import deque, d|")).toEqual(["defaultdict", "Counter", "OrderedDict"]);
    expect(pick("from heapq import heap|", "heappush")).toMatchObject({ startColumn: 19 });
    expect(labels("from numpy import a|")).toEqual([]);
  });

  it("leaves out imports the file already has", () => {
    expect(labels("import math\nimp|")).not.toContain("import math");
    expect(labels("from collections import deque\nfrom c|")).not.toContain("from collections import deque");
    expect(labels("import math|")).not.toContain("import math");
  });

  it("stays out of the way of other code", () => {
    expect(labels("for|")).not.toContain("from collections import deque");
    expect(labels("class Solution:\n    f|")).not.toContain("from collections import deque");
  });
});

describe("names in code", () => {
  const body = "class Solution:\n    def run(self):\n        q = de|";

  it("adds the import at the top when there are none", () => {
    expect(pick(body, "deque")).toMatchObject({
      startColumn: 13,
      edit: { line: 1, column: 1, text: "from collections import deque\n\n" },
    });
  });

  it("joins an import from the same module", () => {
    expect(pick(`from collections import Counter  # counts\n${body}`, "deque")?.edit).toEqual({
      line: 1, column: 32, text: ", deque",
    });
  });

  it("goes after the last import, bracketed ones included", () => {
    expect(pick(`import math\nfrom collections import (\n    Counter,\n)\n${body}`, "deque")?.edit).toEqual({
      line: 4, column: 2, text: "\nfrom collections import deque",
    });
  });

  it("skips what is already imported or defined", () => {
    expect(labels(`from collections import deque\n${body}`)).not.toContain("deque");
    expect(labels(`from collections import *\n${body}`)).not.toContain("deque");
    expect(labels("import heapq\nh|")).not.toContain("heapq");
    expect(labels("combinations = []\ncomb|")).not.toContain("combinations");
    expect(labels("def heapify(nums):\n    pass\nheap|")).not.toContain("heapify");
    expect(labels("if permutations == 2:\n    perm|")).toContain("permutations");
  });

  it("offers nothing after a dot or without a word", () => {
    expect(labels("import heapq\nheapq.heap|")).toEqual([]);
    expect(labels("    |")).toEqual([]);
  });
});
