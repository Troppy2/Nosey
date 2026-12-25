import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { ArrowLeftIcon } from "../icons";
import { useMobileShell } from "../lib/useMobileShell";
import "../styles/components/sd-mobile.css";

/**
 * The header of a System Design page. On a phone the back control lives in a
 * full-width bar that sticks to the top, so content scrolls under a solid edge
 * and never behind a loose button.
 */
export function SdPageHeader({
  to,
  backLabel,
  title,
  children,
}: {
  to: string;
  backLabel: string;
  title: string;
  children: ReactNode;
}) {
  const isMobileShell = useMobileShell();
  const back = (
    <Link className="flash-back-btn" to={to} aria-label={backLabel} title={backLabel}>
      <ArrowLeftIcon size={18} />
    </Link>
  );
  return (
    <>
      {isMobileShell ? (
        <div className="sd-topbar">
          {back}
          {/* The h1 below names the page for screen readers and is hidden on screen (sd-mobile.css). */}
          <span className="sd-topbar-title" aria-hidden="true">
            {title}
          </span>
        </div>
      ) : null}
      <header className="page-header mode-header">
        {isMobileShell ? null : back}
        <div className="sd-header-main">{children}</div>
      </header>
    </>
  );
}
