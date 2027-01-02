import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useT } from "./i18n";

export function UpdateBanner() {
  const { t } = useT();
  const [version, setVersion] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let unlisten = () => {};
    (async () => {
      try {
        const current = await invoke<string | null>("update_offer");
        if (alive && current) setVersion(current);
        const stop = await listen<{ version: string }>(
          "update-available",
          (event) => {
            if (event.payload?.version) {
              setLater(false);
              setVersion(event.payload.version);
            }
          },
        );
        unlisten = () => {
          stop();
        };
      } catch {
        // The desktop shell is not available (tests, or a plain browser).
      }
    })();
    return () => {
      alive = false;
      unlisten();
    };
  }, []);
  if (!version || later) return null;
  return (
    <div
      role="status"
      style={{
        display: "flex",
        gap: 12,
        alignItems: "center",
        justifyContent: "space-between",
        margin: "12px 16px 0",
        padding: "8px 12px",
        border: "1px solid var(--line, #d7d2c8)",
        borderRadius: 8,
        background: "var(--paper, #fff)",
      }}
    >
      <span>
        {t("update.available", { version })}
        {installError ? ` ${installError}` : ""}
      </span>
      <span style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          className="secondary compact"
          disabled={busy}
          onClick={() => setLater(true)}
        >
          {t("update.later")}
        </button>
        <button
          type="button"
          className="compact"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setInstallError(null);
            try {
              await invoke("install_update");
            } catch {
              setInstallError(t("update.installFailed"));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("update.action")}
        </button>
      </span>
    </div>
  );
}
