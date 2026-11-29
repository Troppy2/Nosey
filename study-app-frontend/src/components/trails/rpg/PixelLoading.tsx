import { PixelSprite } from "./PixelSprite";
import "../../../styles/components/pt-loading.css";

/** A blocky placeholder bar for pixel frames (no rounding, stepped pulse). */
export function PixelBar({ className = "" }: { className?: string }) {
  return <span className={`ptf-px-bar ${className}`} aria-hidden="true" />;
}

/** Three pixel squares lighting in turn: the pixel screens' "still working". */
export function PixelDots() {
  return (
    <span className="ptf-px-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** Kojo hopping beside a pixel line, for waits inside pixel frames (gear, fights). */
export function PixelLoading({ label }: { label: string }) {
  return (
    <div className="ptf-px-loading" role="status">
      <PixelSprite name="kojo" px={4} className="ptf-bob" />
      <span>
        {label}
        <PixelDots />
      </span>
    </div>
  );
}
