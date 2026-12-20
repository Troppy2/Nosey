import type { Concept } from "./types";

/** Every part a module can have, in display order. Mirrors backend SUB_MODULES. */
export const ALL_PARTS = ["notes", "video", "visualizer", "project", "design", "quiz"] as const;
export type ModulePart = (typeof ALL_PARTS)[number];

/**
 * The parts this module actually has. Notes, video and quiz always; the two
 * Python exercises only when authored, and the design part (a case study's whole design or a module's short practice) when authored. Completion counts exactly these, here
 * and on the server (sd_module_parts.json).
 */
export function conceptParts(concept: Concept): ModulePart[] {
  return ALL_PARTS.filter((part) => {
    if (part === "visualizer") return Boolean(concept.visualizer);
    if (part === "project") return Boolean(concept.project);
    if (part === "design") return Boolean(concept.design);
    return true;
  });
}
