import { Link } from "react-router-dom";
import { ChevronLeftIcon } from "../../icons";
import { useMobileShell } from "../../lib/useMobileShell";
import { PixelBar, PixelDots } from "./rpg/PixelLoading";
import { TrailSceneLoading } from "./TrailScene";
import "../../styles/components/pt-loading.css";

/**
 * The Pattern trails map while it loads. The heading is static copy, so it shows for
 * real; the level chip, the land panel and the side panel are pixel bars in their
 * final frames, and the scene is the real sky and road with Kojo walking in place.
 */
export function TrailMapLoading() {
  const mobile = useMobileShell();
  return (
    <div className="page pt-page pt-map-page" role="status" aria-label="Loading pattern trails">
      <Link to="/leetcode" className="pt-back">
        <ChevronLeftIcon size={16} /> KojoCode
      </Link>
      <div className="pt-map-head">
        <div>
          <h1>Pattern trails</h1>
          <p className="muted">Learn which technique a problem needs. Pick a land, walk its paths, catch the yarn.</p>
        </div>
        <div className="pt-map-badges" aria-hidden="true">
          <PixelBar className="ptf-px-bar--chip" />
          <PixelBar className="ptf-px-bar--count" />
        </div>
      </div>
      <TrailSceneLoading variant="map" orientation={mobile ? "vertical" : "horizontal"} count={8}>
        <div className="ptf ptf-box pt-loading-caption">
          Unrolling the map
          <PixelDots />
        </div>
      </TrailSceneLoading>
      <div className="pt-map-body" aria-hidden="true">
        <section className="pt-panel">
          <div className="pt-panel-head">
            <PixelBar className="ptf-px-bar--heading" />
            <PixelBar className="ptf-px-bar--meta" />
          </div>
          <PixelBar className="ptf-px-bar--line" />
          <div className="pt-loading-rows">
            {[0, 1, 2].map((i) => (
              <span key={i} className="pt-loading-row" />
            ))}
          </div>
        </section>
        <section className="pt-panel">
          <PixelBar className="ptf-px-bar--heading" />
          <PixelBar className="ptf-px-bar--line" />
          <PixelBar className="ptf-px-bar--line ptf-px-bar--short" />
        </section>
      </div>
    </div>
  );
}
