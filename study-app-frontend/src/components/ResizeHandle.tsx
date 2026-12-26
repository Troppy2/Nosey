import { useEffect, useRef, useState } from "react";
import { scopeKey } from "../lib/api";
import "../styles/components/resize-handle.css";

/** A pane size the user drags, remembered on this device. `null` until they change it. */
export function usePaneSize(key: string) {
  const [size, setSize] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(scopeKey(key)));
      return Number.isFinite(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      if (size === null) localStorage.removeItem(scopeKey(key));
      else localStorage.setItem(scopeKey(key), String(size));
    } catch {
      /* storage blocked: the size just does not persist */
    }
  }, [key, size]);
  return [size, setSize] as const;
}

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** The size for a pointer at `clientX`, given the handle. Clamped here. */
  measure: (clientX: number, handle: HTMLElement) => number;
  /** The sized pane is to the right, so the left arrow grows it. */
  reverse?: boolean;
  onChange: (value: number) => void;
  /** Double click: back to the default size. */
  onReset: () => void;
  className?: string;
};

/** A vertical bar between two panes: drag it, or focus it and use the arrow keys. */
export function ResizeHandle({ label, value, min, max, step, measure, reverse, onChange, onReset, className = "" }: Props) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <div
      className={`resize-handle ${className}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      title="Drag to resize, double click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) onChange(clamp(measure(e.clientX, e.currentTarget)));
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const grow = (e.key === "ArrowRight") !== Boolean(reverse);
        onChange(clamp(value + (grow ? step : -step)));
      }}
    />
  );
}
