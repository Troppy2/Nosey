import { Link } from "react-router-dom";
import { ArrowLeftIcon } from "../../icons";
import { PixelLoading } from "../trails/rpg/PixelLoading";
import { PixelSprite } from "../trails/rpg/PixelSprite";

type TDStatusScreenProps = {
  title: string;
  backTo: string;
  backLabel: string;
} & (
  | { loadingLabel: string; message?: never; sprite?: never; onRetry?: never }
  | { loadingLabel?: never; message: string; sprite?: string; onRetry?: () => void }
);

export function TDStatusScreen({ title, backTo, backLabel, loadingLabel, message, sprite, onRetry }: TDStatusScreenProps) {
  return (
    <div className="page td-page td-status-page ptf">
      <section className="td-gear-frame td-status-frame" aria-labelledby="td-status-title">
        <header className="ptf-hud-titlebar td-gear-titlebar">
          <h1 id="td-status-title">{title}</h1>
        </header>
        <div className="td-status-body">
          {loadingLabel ? (
            <PixelLoading label={loadingLabel} />
          ) : (
            <div className="td-status-message">
              <span className="td-status-sprite"><PixelSprite name={sprite ?? "td-bowl-empty"} px={4} /></span>
              <p role={onRetry ? "alert" : undefined}>{message}</p>
            </div>
          )}
          <div className="td-status-actions">
            {onRetry ? <button type="button" className="ptf-btn" onClick={onRetry}>Try again</button> : null}
            <Link className="ptf-btn ptf-btn--ghost td-link-btn" to={backTo}>
              <ArrowLeftIcon size={17} aria-hidden="true" />
              {backLabel}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
