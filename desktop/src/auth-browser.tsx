import { useEffect, useState } from "react";
import type { Run, Snapshot } from "./types";
import { Brand, Field, Icon } from "./ui";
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
          <p className="eyebrow">Your affiliate workspace</p>
          <h1>
            A clearer view.
            <br />A calmer workflow.
          </h1>
          <p>
            Campaigns, commissions and profit.
            <br />
            Together on your Windows PC.
          </p>
          <ul>
            <li>
              <Icon name="computer" />
              Your campaign data stays local
            </li>
            <li>
              <Icon name="shield" />
              Every new campaign starts paused
            </li>
            <li>
              <Icon name="chart" />
              Profit based on recorded commissions
            </li>
          </ul>
        </div>
        <small>Private beta · Windows desktop</small>
      </section>
      <section className="auth-form">
        <div className="auth-form-inner">
          <p className="eyebrow">
            {s.mock
              ? "MOCK GATEWAY · local example data"
              : "Welcome to AffGrowKit"}
          </p>
          <h2>Your workspace awaits.</h2>
          <p>
            Sign in or create an account in your browser, then approve this PC.
            Your credentials stay protected by Windows.
          </p>
          {status === "pending" && handoff ? (
            <div className="browser-signin" role="status">
              <p>Match this code in your browser:</p>
              <div className="signin-code">{handoff.user_code}</div>
              <strong>Waiting for your approval…</strong>
              <p>{remaining}s remaining. Only approve if both codes match.</p>
              <button
                className="secondary"
                onClick={async () => {
                  setStatus("");
                  setHandoff(null);
                  await run("desktop_cancel");
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button className="full" disabled={busy} onClick={begin}>
              {status ? "Try again" : "Sign in with your browser"}
              <Icon name="arrow" />
            </button>
          )}
          {["denied", "expired", "error"].includes(status) && (
            <p className="loss" role="status">
              {status === "denied"
                ? "Sign-in was denied. Start again when ready."
                : status === "expired"
                  ? "This sign-in expired. Please try again."
                  : "Sign-in interrupted. Check your connection and try again."}
            </p>
          )}
          <p className="help">
            Accounts are managed on app.affgrowkit.com. Google Ads connection is
            a separate step.
          </p>
          {s.mock && (
            <div className="info">
              MOCK GATEWAY: the browser opens a blank tab and sign-in is
              approved locally after about 2 seconds.
            </div>
          )}
          {s.user && (
            <div className="cached-export">
              <p>
                Local workspace for {s.user.email} is still on this PC. You can
                export it even after your server session expires.
              </p>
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
                Export local data
              </button>
              {exported && (
                <p className="file-path" role="status">
                  Saved: {exported.json_path}
                  <br />
                  {exported.zip_path}
                </p>
              )}
            </div>
          )}
          <details className="gateway-config">
            <summary>Gateway connection</summary>
            <Field
              label="Gateway URL"
              hint="Changing this signs you out. HTTPS required except loopback development."
            >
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
              Save gateway
            </button>
          </details>
        </div>
      </section>
    </div>
  );
}
export function AdsLocked({ run }: { run: Run }) {
  return (
    <section className="panel ads-locked">
      <span className="badge">PRO FEATURE</span>
      <div className="empty-icon">
        <Icon name="shield" size={30} />
      </div>
      <p className="eyebrow">Your next step with AffGrowKit</p>
      <h1>Google Ads tools, with Pro.</h1>
      <p>
        Connect your Ads account, sync campaigns, explore keywords and manage
        your advertising from this workspace.
      </p>
      <div className="actions">
        <button onClick={() => run("account_web")}>
          Upgrade on app.affgrowkit.com <Icon name="arrow" />
        </button>
        <button className="secondary" onClick={() => run("refresh_account")}>
          Refresh plan
        </button>
      </div>
      <p className="help">
        Projects, commissions and export stay available on Free.
      </p>
    </section>
  );
}
