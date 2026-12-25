/** Focus rings are for people moving with the keyboard. The browser's :focus-visible is
    looser: tap a tab, then press any key at all (Shift, a letter), and it draws a ring
    around the tapped tab. This marks <html data-pointer-focus> while the pointer is what
    last moved the focus, and styles/components/focus-ring.css hides rings during that. */
const MOVES_FOCUS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, [role='textbox']"));
}

export function trackFocusSource(doc: Document = document): () => void {
  const root = doc.documentElement;
  const onPointer = () => { root.dataset.pointerFocus = ""; };
  const onKey = (event: KeyboardEvent) => {
    // Arrows in a text field move the caret, not the focus.
    if (event.key !== "Tab" && (!MOVES_FOCUS.has(event.key) || isTextField(event.target))) return;
    delete root.dataset.pointerFocus;
  };
  // Capture: runs before any handler that moves the focus or stops the event.
  doc.addEventListener("pointerdown", onPointer, true);
  doc.addEventListener("keydown", onKey, true);
  return () => {
    doc.removeEventListener("pointerdown", onPointer, true);
    doc.removeEventListener("keydown", onKey, true);
  };
}
