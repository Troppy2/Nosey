import { forwardRef, useId } from "react";
import { Icon, type IconProps } from "./Icon";

// Scratch pad: zoom to fit your ink. A stroke of writing inside four short
// frame corners (shorter than MaximizeIcon's, so the two never read alike).
// Filled: the frame becomes a solid tile with the stroke cut out of it.
const CORNERS =
  "M4 8V6.5Q4 4 6.5 4H8M16 4H17.5Q20 4 20 6.5V8M20 16V17.5Q20 20 17.5 20H16M8 20H6.5Q4 20 4 17.5V16";
const TILE = "M6.5 4H17.5Q20 4 20 6.5V17.5Q20 20 17.5 20H6.5Q4 20 4 17.5V6.5Q4 4 6.5 4Z";
const INK = "M8 13.5C9.2 9.6 10.6 9.6 12 12S14.8 14.4 16 10.5";

export const FitIcon = forwardRef<SVGSVGElement, IconProps>((props, ref) => {
  const mask = `m${useId().replace(/:/g, "")}`;
  return (
    <Icon ref={ref} name="fit" {...props}>
      <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="white" stroke="none" />
        <path d={INK} stroke="black" />
      </mask>
      <g className="icon-fill" mask={`url(#${mask})`} fill="currentColor" stroke="none">
        <path d={TILE} />
      </g>
      <path d={CORNERS} />
      <path className="icon-detail" d={INK} />
    </Icon>
  );
});
FitIcon.displayName = "FitIcon";
