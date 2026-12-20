import { describe, expect, it } from "vitest";

import { markdownToSpeech } from "../../components/episodeSpeech";
import { SD_CONCEPTS, conceptParts } from "./index";
// The server's copy of which parts each module has. ?raw keeps it out of the
// TypeScript project (the file lives in the backend) while vitest still reads it.
import partsManifestRaw from "../../../../study-app-backend/src/data/sd_module_parts.json?raw";
import { validateConcept } from "./validate";
import type { Concept, Exercise } from "./types";

/**
 * Content invariants, checked against every concept in the registry. This file
 * never changes when a concept is added, so it guards every future content PR
 * for free.
 */

const EM_DASH = "\u2014";

const MANIFEST = JSON.parse(partsManifestRaw) as { modules: Record<string, string[]>; focus: Record<string, string[]> };
const PARTS_MANIFEST: Record<string, string[]> = MANIFEST.modules;
const FOCUS_MANIFEST: Record<string, string[]> = MANIFEST.focus;

function sourceStrings(concept: Concept): string[] {
  const exerciseStrings = (exercise: Exercise) => [
    exercise.title,
    exercise.brief,
    exercise.simGuide ?? "",
    exercise.testModule,
    ...exercise.files.map((file) => file.name),
    ...exercise.files.map((file) => file.contents),
  ];
  return [
    concept.title,
    concept.blurb,
    concept.notes,
    ...(concept.visualizer ? exerciseStrings(concept.visualizer) : []),
    ...(concept.project ? exerciseStrings(concept.project) : []),
    ...(concept.design ? [concept.design.prompt, concept.design.scope, concept.design.reference] : []),
    ...concept.quiz.mcq.flatMap((question) => [question.prompt, ...question.options]),
    ...concept.quiz.frq.flatMap((question) => [question.prompt, question.rubric]),
  ];
}

describe.each(SD_CONCEPTS.map((concept) => [concept.id, concept] as const))(
  "concept content: %s",
  (_id, concept) => {
    it("passes validateConcept with no reported problems", () => {
      expect(validateConcept(concept)).toEqual([]);
    });

    it("has exactly 3 mcq and 5 frq", () => {
      expect(concept.quiz.mcq).toHaveLength(3);
      expect(concept.quiz.frq).toHaveLength(5);
    });

    it("gives every mcq four options and a correctIndex in range", () => {
      for (const question of concept.quiz.mcq) {
        expect(question.options).toHaveLength(4);
        expect(question.correctIndex).toBeGreaterThanOrEqual(0);
        expect(question.correctIndex).toBeLessThanOrEqual(3);
      }
    });

    it("gives every frq a non-empty rubric", () => {
      for (const question of concept.quiz.frq) {
        expect(question.rubric.trim().length).toBeGreaterThan(0);
      }
    });

    it("keeps quiz question ids unique within the concept", () => {
      const ids = [...concept.quiz.mcq, ...concept.quiz.frq].map((question) => question.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("has notes between 600 and 1200 words", () => {
      const words = concept.notes.trim().split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(600);
      expect(words).toBeLessThanOrEqual(1200);
    });

    it("agrees with the backend parts manifest, so completion counts the same parts", () => {
      const listed = PARTS_MANIFEST[concept.id];
      const parts = conceptParts(concept);
      if (listed === undefined) {
        // Unlisted means the original five on the server (custom topics only; every bundled module is listed).
        expect(parts).toEqual(["notes", "video", "visualizer", "project", "quiz"]);
      } else {
        expect([...listed].sort()).toEqual([...parts].sort());
      }
    });

    it("grades its practice design on the rows the server's manifest names", () => {
      if (!concept.design) {
        expect(FOCUS_MANIFEST[concept.id]).toBeUndefined();
      } else if (concept.kind === "case-study") {
        expect(concept.design.focus).toBeUndefined();
        expect(FOCUS_MANIFEST[concept.id]).toBeUndefined();
      } else {
        expect([...(concept.design.focus ?? [])].sort()).toEqual([...(FOCUS_MANIFEST[concept.id] ?? [])].sort());
      }
    });

    it("gives every built-in module a design part", () => {
      expect(concept.design).toBeDefined();
    });

    it("gives both exercises at least one editable file", () => {
      for (const exercise of [concept.visualizer, concept.project].filter((e): e is Exercise => Boolean(e))) {
        expect(exercise.files.some((file) => !file.readonly)).toBe(true);
      }
    });

    it("uses unique .py basenames for every exercise file", () => {
      for (const exercise of [concept.visualizer, concept.project].filter((e): e is Exercise => Boolean(e))) {
        const names = exercise.files.map((file) => file.name);
        expect(new Set(names).size).toBe(names.length);
        for (const name of names) {
          expect(name).toMatch(/^[A-Za-z_][A-Za-z0-9_]*\.py$/);
        }
      }
    });

    it("gives both exercises a test module that defines run_tests", () => {
      for (const exercise of [concept.visualizer, concept.project].filter((e): e is Exercise => Boolean(e))) {
        expect(exercise.testModule.length).toBeGreaterThan(0);
        expect(exercise.testModule).toMatch(/def\s+run_tests\s*\(/);
      }
    });

    it("uses LF line endings everywhere", () => {
      for (const source of sourceStrings(concept)) {
        expect(source).not.toContain("\r");
      }
    });

    it("contains no em dash in any source string", () => {
      for (const source of sourceStrings(concept)) {
        expect(source).not.toContain(EM_DASH);
      }
    });

    it("produces read-aloud text with no markup left in it", () => {
      const spoken = markdownToSpeech(concept.notes);
      expect(spoken).not.toContain("`");
      expect(spoken).not.toContain("|");
      expect(spoken).not.toContain("#");
    });
  },
);

describe("the backend parts manifest", () => {
  it("lists only modules that exist", () => {
    const ids = new Set(SD_CONCEPTS.map((concept) => concept.id));
    for (const id of Object.keys(PARTS_MANIFEST)) {
      expect(ids.has(id), `${id} is in sd_module_parts.json but not bundled`).toBe(true);
    }
  });
});
