import { forwardRef } from "react";
import { Icon, type IconProps } from "./Icon";

// Scratch pad: the shapes tool. A triangle, a circle and a soft square, with a
// short line beside them (option B, approved 2026-12-20). Filled when active:
// the three shapes become solid and the line fades out.
const TRIANGLE = "M7.5 3.5L12 11H3Z";
const CIRCLE = "M21 7.2A4 4 0 1 1 13 7.2A4 4 0 1 1 21 7.2Z";
const SQUARE = "M6.5 14H8.5Q11 14 11 16.5V18.5Q11 21 8.5 21H6.5Q4 21 4 18.5V16.5Q4 14 6.5 14Z";
const LINE = "M14 17.5H21";

export const ShapesIcon = forwardRef<SVGSVGElement, IconProps>((props, ref) => (
  <Icon ref={ref} name="shapes" {...props}>
    <g className="icon-fill" fill="currentColor" stroke="none">
      <path d={TRIANGLE} />
      <path d={CIRCLE} />
      <path d={SQUARE} />
    </g>
    <path d={TRIANGLE} />
    <path d={CIRCLE} />
    <path d={SQUARE} />
    <path className="icon-detail" d={LINE} />
  </Icon>
));
ShapesIcon.displayName = "ShapesIcon";
