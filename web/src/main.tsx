import "./polyfills";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/global.css";

void import("./App").then(({ default: App }) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
