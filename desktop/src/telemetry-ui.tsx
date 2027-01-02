import { Component, useEffect, useId, useRef, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useT } from "./i18n";

export function TelemetryPrompt({
  onChoose,
}: {
  onChoose: (value: "yes" | "no") => void;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal?.();
  }, []);
  return (
    <dialog
      open={typeof HTMLDialogElement.prototype.showModal !== "function"}
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id={id}>{t("telemetry.title")}</h2>
      <div className="dialog-body">{t("telemetry.body")}</div>
      <div className="actions">
        <button type="button" onClick={() => onChoose("yes")}>
          {t("telemetry.yes")}
        </button>
        <button type="button" onClick={() => onChoose("no")}>
          {t("telemetry.no")}
        </button>
      </div>
    </dialog>
  );
}

export class CrashBoundary extends Component<
  { children: ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  componentDidCatch() {
    void invoke("report_ui_crash").catch(() => undefined);
  }
  render() {
    if (this.state.crashed) return <CrashNotice />;
    return this.props.children;
  }
}

function CrashNotice() {
  const { t } = useT();
  return (
    <div className="boot">
      <h1>{t("telemetry.crashTitle")}</h1>
      <p>{t("telemetry.crashBody")}</p>
    </div>
  );
}
