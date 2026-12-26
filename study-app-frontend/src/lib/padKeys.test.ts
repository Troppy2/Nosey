import { afterEach, describe, expect, it } from "vitest";
import { padOwnsPointer, padTakesKeys } from "./padKeys";

afterEach(() => {
  document.body.innerHTML = "";
});

function page() {
  document.body.innerHTML = `
    <div class="pad-stage"><div id="pad"></div><input id="label" /></div>
    <div class="monaco-editor"><div class="native-edit-context" id="code" tabindex="0"></div></div>
    <button id="run">Run</button>`;
  const get = (id: string) => document.getElementById(id) as HTMLElement;
  return { pad: get("pad"), code: get("code"), label: get("label"), run: get("run") };
}

describe("scratch pad keys", () => {
  it("leaves keys typed in the code editor alone", () => {
    const { pad, code } = page();
    expect(padTakesKeys(code, pad)).toBe(false);
  });

  it("leaves keys typed in its own label field alone", () => {
    const { pad, label } = page();
    expect(padTakesKeys(label, pad)).toBe(false);
  });

  it("takes keys right after a slider was dragged", () => {
    const { pad, label } = page();
    label.setAttribute("type", "range");
    expect(padTakesKeys(label, pad)).toBe(true);
  });

  it("takes keys when nothing is being typed into", () => {
    const { pad } = page();
    expect(padTakesKeys(document.body, pad)).toBe(true);
  });

  it("takes nothing once its tab is closed", () => {
    const { pad } = page();
    pad.remove();
    expect(padTakesKeys(document.body, pad)).toBe(false);
  });

  it("zooms only over itself when embedded, anywhere in the dialog when full screen", () => {
    const { pad, run } = page();
    expect(padOwnsPointer(pad, pad)).toBe(true);
    expect(padOwnsPointer(run, pad)).toBe(false);
    document.body.innerHTML = `<div role="dialog"><p id="q"></p><div id="pad2"></div></div>`;
    expect(padOwnsPointer(document.getElementById("q"), document.getElementById("pad2"))).toBe(true);
  });
});
