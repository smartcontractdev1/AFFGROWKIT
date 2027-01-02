import { useEffect, useState } from "react";
import type { Run, Snapshot } from "./types";
import { Brand, Field, Icon } from "./ui";
import { useT } from "./i18n";
type Handoff = { user_code: string; expires_in: number; interval: number };
export function Auth({
  s,
  run,
  busy,
}: {
  s: Snapshot;
  run: Run;
  busy: boolean;
}) {
  const [gateway, setGateway] = useState(s.gateway_url),
    [handoff, setHandoff] = useState<Handoff | null>(null),
    [status, setStatus] = useState(""),
    [remaining, setRemaining] = useState(0),
    [exported, setExported] = useState<{
      json_path: string;
      zip_path: string;
    } | null>(null);
  const { t } = useT();
  useEffect(() => {
    if (status !== "pending" || !handoff) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const result = await run<Snapshot & { status?: string }>(
        "desktop_poll",
        {},
        true,
      );
      if (!alive) return;
      if (!result) {
        setStatus("error");
        return;
      }
      if (result.signed_in) {
        setStatus("done");
        if (
          result.entitlements.ads &&
          result.selection &&
          result.google_connected
        )
          await run("sync", { days: result.period_days });
      } else if (result.status === "pending")
        timer = setTimeout(poll, handoff!.interval * 1000);
      else setStatus(result.status || "error");
    }
    timer = setTimeout(poll, handoff.interval * 1000);
    const countdown = setInterval(
      () => setRemaining((n) => Math.max(0, n - 1)),
      1000,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(countdown);
    };
  }, [status, handoff, run]);
  useEffect(() => {
    if (status === "pending" && remaining === 0) {
      setStatus("expired");
      void run("desktop_cancel");
    }
  }, [remaining, status, run]);
  async function begin() {
    setStatus("");
    setHandoff(null);
    const r = await run<Handoff>("desktop_begin");
    if (r) {
      setHandoff(r);
      setRemaining(r.expires_in);
      setStatus("pending");
    } else setStatus("error");
  }
  return (
    <div className="auth-layout">
      <section className="auth-story">
        <Brand />
        <div>
          <p className="eyebrow">{t("auth.eyebrow")}</p>
          <h1>
            {t("auth.titleLine1")}
            <br />
            {t("auth.titleLine2")}
          </h1>
          <p>
            {t("auth.story")}
            <br />
            {t("auth.storyLocal")}
          </p>
          <ul>
            <li>
              <Icon name="computer" />
              {t("auth.localData")}
            </li>
            <li>
              <Icon name="shield" />
              {t("auth.startsPaused")}
            </li>
            <li>
              <Icon name="chart" />
              {t("auth.profitBasis")}
            </li>
          </ul>
        </div>
        <small>{t("auth.beta")}</small>
      </section>
      <section className="auth-form">
        <div className="auth-form-inner">
          <p className="eyebrow">
            {s.mock ? t("mock.authEyebrow") : t("auth.welcome")}
          </p>
          <h2>{t("auth.awaits")}</h2>
          <p>{t("auth.intro")}</p>
          {status === "pending" && handoff ? (
            <div className="browser-signin" role="status">
              <p>{t("auth.matchCode")}</p>
              <div className="signin-code">{handoff.user_code}</div>
              <strong>{t("auth.waiting")}</strong>
              <p>{t("auth.remaining", { n: remaining })}</p>
              <button
                className="secondary"
                onClick={async () => {
                  setStatus("");
                  setHandoff(null);
                  await run("desktop_cancel");
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          ) : (
            <button className="full" disabled={busy} onClick={begin}>
              {status ? t("auth.tryAgain") : t("auth.signIn")}
              <Icon name="arrow" />
            </button>
          )}
          {["denied", "expired", "error"].includes(status) && (
            <p className="loss" role="status">
              {status === "denied"
                ? t("auth.denied")
                : status === "expired"
                  ? t("auth.expired")
                  : t("auth.interrupted")}
            </p>
          )}
          <p className="help">{t("auth.managed")}</p>
          {s.mock && <div className="info">{t("mock.authInfo")}</div>}
          {s.user && (
            <div className="cached-export">
              <p>{t("auth.cached", { email: s.user.email })}</p>
              <button
                className="secondary"
                disabled={busy}
                onClick={async () => {
                  const r = await run<{ json_path: string; zip_path: string }>(
                    "export",
                  );
                  if (r) setExported(r);
                }}
              >
                {t("auth.export")}
              </button>
              {exported && (
                <p className="file-path" role="status">
                  {t("auth.saved", { json: exported.json_path })}
                  <br />
                  {exported.zip_path}
                </p>
              )}
            </div>
          )}
          <details className="gateway-config">
            <summary>{t("auth.gatewaySummary")}</summary>
            <Field label={t("auth.gatewayUrl")} hint={t("auth.gatewayHint")}>
              <input
                type="url"
                value={gateway}
                onChange={(e) => setGateway(e.target.value)}
                disabled={status === "pending"}
              />
            </Field>
            <button
              className="secondary"
              disabled={busy || status === "pending"}
              onClick={() => run("gateway", { url: gateway })}
            >
              {t("auth.saveGateway")}
            </button>
          </details>
        </div>
      </section>
    </div>
  );
}
export function AdsLocked({ run }: { run: Run }) {
  const { t } = useT();
  return (
    <section className="panel ads-locked">
      <span className="badge">{t("locked.badge")}</span>
      <div className="empty-icon">
        <Icon name="shield" size={30} />
      </div>
      <p className="eyebrow">{t("locked.eyebrow")}</p>
      <h1>{t("locked.title")}</h1>
      <p>{t("locked.body")}</p>
      <div className="actions">
        <button onClick={() => run("account_web")}>
          {t("locked.upgrade")} <Icon name="arrow" />
        </button>
        <button className="secondary" onClick={() => run("refresh_account")}>
          {t("locked.refresh")}
        </button>
      </div>
      <p className="help">{t("locked.freeKeeps")}</p>
    </section>
  );
}
