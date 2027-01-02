import { createRoot } from "react-dom/client";
import App from "./App";
import { I18nProvider } from "./i18n";
import { CrashBoundary } from "./telemetry-ui";
import "./styles.css";
createRoot(document.getElementById("root")!).render(
  <I18nProvider>
    <CrashBoundary>
      <App />
    </CrashBoundary>
  </I18nProvider>,
);
