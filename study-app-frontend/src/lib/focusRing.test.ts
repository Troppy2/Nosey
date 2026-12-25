import { afterEach, beforeEach, expect, it } from "vitest";
import { trackFocusSource } from "./focusRing";

let stop: () => void;
const byPointer = () => "pointerFocus" in document.documentElement.dataset;
const press = (key: string, on: Element = document.body) => on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
const tap = () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));

beforeEach(() => { stop = trackFocusSource(); });
afterEach(() => { stop(); delete document.documentElement.dataset.pointerFocus; document.body.innerHTML = ""; });

it("keeps rings until the pointer is used", () => {
  expect(byPointer()).toBe(false);
});

it("a tap hides rings, and other keys do not bring them back", () => {
  tap();
  for (const key of ["Shift", "Control", "a", " ", "Enter", "Escape"]) press(key);
  expect(byPointer()).toBe(true);
});

it("Tab and arrow keys show them again", () => {
  for (const key of ["Tab", "ArrowRight", "Home"]) {
    tap();
    press(key);
    expect(byPointer()).toBe(false);
  }
});

it("arrows inside a text field only move the caret", () => {
  document.body.innerHTML = "<textarea></textarea>";
  tap();
  press("ArrowLeft", document.querySelector("textarea")!);
  expect(byPointer()).toBe(true);
});
