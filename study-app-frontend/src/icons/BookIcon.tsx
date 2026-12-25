import { forwardRef } from "react";
import { Icon, type IconProps } from "./Icon";

// Tests / reading. Open book with bowed pages meeting at a spine.
// Not Lucide BookOpen (flat rectangular pages, straight spine top).
// Filled, it is two separate pages: a slit cut into one solid shape closes up at 16px.
export const BookIcon = forwardRef<SVGSVGElement, IconProps>((props, ref) => (
  <Icon ref={ref} name="book" {...props}>
    <g className="icon-fill" fill="currentColor" stroke="none">
      <path d="M10.9 8.1Q10.9 7 10 6.2C8.6 4.8 7 4 5.5 4Q2 4 2 7.5V15.5Q2 19 5.5 19C7 19 8.2 19.3 9.4 20Q10.9 20.7 10.9 19.2Z" />
      <path d="M13.1 8.1Q13.1 7 14 6.2C15.4 4.8 17 4 18.5 4Q22 4 22 7.5V15.5Q22 19 18.5 19C17 19 15.8 19.3 14.6 20Q13.1 20.7 13.1 19.2Z" />
    </g>
    <path
      className="icon-detail"
      d="M12 7.6C10.2 6 7.8 5 5.5 5Q3 5 3 7.5V15.5Q3 18 5.5 18C7.8 18 10.2 18.6 12 20C13.8 18.6 16.2 18 18.5 18Q21 18 21 15.5V7.5Q21 5 18.5 5C16.2 5 13.8 6 12 7.6ZM12 7.6V20"
    />
  </Icon>
));
BookIcon.displayName = "BookIcon";
