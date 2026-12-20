import { useCallback, useEffect, useRef, useState } from "react";
import { scopeKey } from "../lib/api";
import { ScratchPadBoard, emptyScratchPad, parseScratchPadJson, serializeScratchPad, type ScratchPadData } from "./ScratchPad";
import "../styles/components/editor-pad.css";

const SAVE_DELAY_MS = 400;

function padKey(slug: string): string {
  return scopeKey(`nosey_lc_pad_${slug}`);
}

function readPad(key: string): ScratchPadData {
  try {
    const raw = localStorage.getItem(key);
    return raw ? parseScratchPadJson(raw) : emptyScratchPad();
  } catch {
    return emptyScratchPad();
  }
}

function writePad(key: string, data: ScratchPadData) {
  try {
    localStorage.setItem(key, serializeScratchPad(data));
  } catch {
    // Storage full or blocked: the pad still works for this visit.
  }
}

/**
 * KojoCode "Scratch pad" dock tab: the full pad, on the page, one per problem.
 * Kept on this device, like the pad in a practice question. The canvas ignores
 * its strokes prop unless it is the object it emitted, so the emitted object is
 * what is held and handed back.
 */
export function EditorScratchPad({ slug }: { slug: string }) {
  const key = padKey(slug);
  const [data, setData] = useState<ScratchPadData>(() => readPad(key));
  const latest = useRef({ key, data });
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const dirty = useRef(false);
  latest.current = { key, data };

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    writePad(latest.current.key, latest.current.data);
  }, []);

  // Leaving the tab or the problem must not lose the last strokes.
  useEffect(() => flush, [flush]);
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [flush]);

  function change(next: ScratchPadData) {
    latest.current = { key, data: next };
    setData(next);
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  }

  return (
    <div className="lc-editor-pad">
      <ScratchPadBoard data={data} onChange={change} paperStyle="graph" />
    </div>
  );
}
