import { describe, expect, it } from "vitest";

import { caching } from "./caching/meta";
import { conceptParts } from "./parts";
import { validateConcept } from "./validate";

describe("conceptParts", () => {
  it("gives a module with exercises and a practice design all six parts", () => {
    expect(conceptParts(caching)).toEqual(["notes", "video", "visualizer", "project", "design", "quiz"]);
  });

  it("gives a module without exercises or a design notes, video and quiz", () => {
    const reading = { ...caching, visualizer: undefined, project: undefined, design: undefined };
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

  it("refuses a case study without a design, or with a focus", () => {
    const reading = { ...caching, visualizer: undefined, project: undefined, design: undefined };
    expect(validateConcept({ ...reading, kind: "case-study" })).toContain("a case study needs a design part");
    expect(
      validateConcept({
        ...reading,
        kind: "case-study",
        design: { prompt: "a", scope: "b", reference: "c", focus: ["api", "tradeoffs"] },
      }),
    ).toContain("a case study is graded on every row, so it has no focus");
  });

  it("gives a practice design a focus of 2 to 4 known rubric rows", () => {
    const reading = { ...caching, visualizer: undefined, project: undefined };
    const practice = (focus?: string[]) => ({ ...reading, design: { prompt: "a", scope: "b", reference: "c", focus } });
    expect(validateConcept(practice(["api", "tradeoffs"]))).toEqual([]);
    expect(conceptParts(practice(["api", "tradeoffs"]))).toEqual(["notes", "video", "design", "quiz"]);
    for (const bad of [undefined, ["api"], ["api", "tradeoffs", "estimates", "requirements", "data_model"]]) {
      expect(validateConcept(practice(bad))).toContain("a practice design needs a focus of 2 to 4 rubric rows");
    }
    expect(validateConcept(practice(["api", "nope"]))).toContain("design focus names an unknown or repeated rubric row");
    expect(validateConcept(practice(["api", "api"]))).toContain("design focus names an unknown or repeated rubric row");
  });
});
