import React from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import App from "./app/App";
import { trackFocusSource } from "./lib/focusRing";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/styles.css";
import "./icons/icons.css";
import "./styles/components/mobile-shell.css";
import "./styles/components/spinners.css";
import "./styles/pages/kojocode-editor.css";
import "./styles/components/focus-ring.css";

trackFocusSource();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
    <SpeedInsights />
    <Analytics />
  </React.StrictMode>,
);
