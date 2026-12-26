// Which keys the scratch pad may take. The pad listens on the window, and an embedded
// pad (the KojoCode dock, a lesson) stays mounted while you type somewhere else.

/** Everything you can type into. Monaco types into a plain div (EditContext), so it is
 * matched by its wrapper: it is neither an input nor contenteditable. A size slider is
 * an input nobody types into, so undo still works right after dragging one. */
const TYPING = "input:not([type='range']), textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], .monaco-editor, .cm-editor, math-field";

export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TYPING) !== null;
}

/** False while the pad's tab is closed (its host is detached) or you are typing. */
export function padTakesKeys(target: EventTarget | null, pad: Element | null): boolean {
  return !!pad?.isConnected && !isTypingTarget(target);
}

/** Zoom gestures: a full-screen pad owns the whole dialog, an embedded one only itself. */
export function padOwnsPointer(target: EventTarget | null, pad: Element | null): boolean {
  if (!pad?.isConnected || !(target instanceof Node)) return false;
  return (pad.closest("[role='dialog']") ?? pad.closest(".pad-stage") ?? pad).contains(target);
}
