import { describe, expect, it } from "vitest";

import { caching } from "./caching/meta";
import { conceptParts } from "./parts";
import { validateConcept } from "./validate";

describe("conceptParts", () => {
  it("gives a module with exercises all five parts", () => {
    expect(conceptParts(caching)).toEqual(["notes", "video", "visualizer", "project", "quiz"]);
  });

  it("gives a module without exercises notes, video and quiz", () => {
    const reading = { ...caching, visualizer: undefined, project: undefined };
    expect(conceptParts(reading)).toEqual(["notes", "video", "quiz"]);
    expect(validateConcept(reading)).toEqual([]);
  });

  it("refuses half a pair of exercises", () => {
    expect(validateConcept({ ...caching, project: undefined })).toContain(
      "visualizer and project must both be present or both be absent",
    );
  });

  it("refuses a unit that does not exist", () => {
    expect(validateConcept({ ...caching, unit: "nowhere" })).toContain('unit "nowhere" is not one of SD_UNITS');
  });

  it("gives a case study notes, video, design and quiz", () => {
    const study = {
      ...caching,
      kind: "case-study" as const,
      visualizer: undefined,
      project: undefined,
      design: { prompt: "Design X.", scope: "Small.", reference: "Do Y." },
    };
    expect(conceptParts(study)).toEqual(["notes", "video", "design", "quiz"]);
    expect(validateConcept(study)).toEqual([]);
  });

  it("refuses a case study without a design, and a design outside a case study", () => {
    const reading = { ...caching, visualizer: undefined, project: undefined };
    expect(validateConcept({ ...reading, kind: "case-study" })).toContain("a case study needs a design part");
    expect(
      validateConcept({ ...reading, design: { prompt: "a", scope: "b", reference: "c" } }),
    ).toContain("only case studies have a design part");
  });
});
