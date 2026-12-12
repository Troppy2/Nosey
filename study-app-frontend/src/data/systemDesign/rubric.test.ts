import { describe, expect, it } from "vitest";

// The backend owns the grading; ?raw keeps the Python file out of the TS project.
import rubricPyRaw from "../../../../study-app-backend/src/services/sd_rubric.py?raw";
import schemaPyRaw from "../../../../study-app-backend/src/schemas/system_design_schema.py?raw";
import { SD_CONCEPTS } from "./index";
import { SD_DESIGN_SECTIONS, SD_RUBRIC } from "./rubric";

describe("the frontend rubric copy", () => {
  it("has exactly the backend's row ids, in order", () => {
    const backendIds = [...rubricPyRaw.matchAll(/RubricRow\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(backendIds.length).toBe(8);
    expect(SD_RUBRIC.map((row) => row.id)).toEqual(backendIds);
  });

  it("sends the design sections the backend accepts", () => {
    const block = /DESIGN_SECTIONS[^=]*=\s*\(([\s\S]*?)\)/.exec(schemaPyRaw)?.[1] ?? "";
    const backendSections = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(SD_DESIGN_SECTIONS.map((row) => row.id)).toEqual(backendSections);
  });

  it("links every row only to modules that exist", () => {
    const ids = new Set(SD_CONCEPTS.map((concept) => concept.id));
    for (const row of SD_RUBRIC) {
      expect(row.modules.length).toBeGreaterThan(0);
      for (const id of row.modules) expect(ids.has(id), `${row.id} links ${id}`).toBe(true);
    }
  });
});
