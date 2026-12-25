import { useEffect, useState, type FormEvent } from "react";
import type { Account, ScreenProps, Run, Snapshot } from "./types";
import { Brand, Field, Icon, Skeleton } from "./ui";

export function Auth({
  s,
  run,
  busy,
}: {
  s: Snapshot;
  run: Run;
  busy: boolean;
}) {
  const [register, setRegister] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [gateway, setGateway] = useState(s.gateway_url),
    [exported, setExported] = useState<{
      json_path: string;
      zip_path: string;
    } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = await run("auth", { email, password, register });
    setPassword("");
    if (result?.selection && result.google_connected) {
      await run("sync", { days: result.period_days });
    }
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
              ? "Mock gateway · local example data"
              : "Welcome to AffGrowKit"}
          </p>
          <h2>{register ? "Create your workspace" : "Welcome back."}</h2>
          <p>
            {register
              ? "Create your app account to get started."
              : "Sign in to your private affiliate workspace."}
          </p>
          <form onSubmit={submit}>
            <Field label="Email">
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field
              label="Password"
              hint={
                register
                  ? "At least 10 characters."
                  : s.mock
                    ? "Mock mode: any password with at least 10 characters."
                    : undefined
              }
            >
              <input
                type="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register || s.mock ? 10 : 1}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <button className="full" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
              <Icon name="arrow" />
            </button>
          </form>
          <p className="switch-auth">
            {register ? "Already have an account?" : "New to AffGrowKit?"}{" "}
            <button
              className="text-button"
              onClick={() => {
                setRegister(!register);
                setPassword("");
              }}
            >
              {register ? "Sign in" : "Create an account"}
            </button>
          </p>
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
              />
            </Field>
            <button
              className="secondary"
              disabled={busy}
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
export function Connect({ s, run, busy, go }: ScreenProps) {
  const [status, setStatus] = useState(""),
    [accounts, setAccounts] = useState<Account[] | null>(null),
    [loading, setLoading] = useState(false),
    [expires, setExpires] = useState(0);
  async function load() {
    setLoading(true);
    const a = await run<Account[]>("accounts");
    if (a) setAccounts(a);
    setLoading(false);
  }
  useEffect(() => {
    if (s.google_connected) void load();
  }, [s.google_connected]);
  useEffect(() => {
    if (status !== "pending") return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const result = await run<{ status: string }>("google_poll", {}, true);
      if (!live) return;
      if (!result) {
        setStatus("error");
        return;
      }
      if (result.status === "pending") {
        timer = setTimeout(poll, 2000);
      } else {
        setStatus(result.status);
        await run("snapshot");
      }
    }
    timer = setTimeout(poll, 2000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [status, run]);
  useEffect(() => {
    if (status !== "pending") return;
    const t = setInterval(() => setExpires((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, [status]);
  async function begin() {
    const r = await run<{ status: string; expires_in: number }>("google_begin");
    if (r) {
      setStatus(r.status);
      setExpires(r.expires_in);
    }
  }
  async function choose(a: Account) {
    if (await run("select_account", { customer_id: a.customer_id })) {
      await run("sync", { days: 30 });
      go("Campaigns");
    }
  }
  return (
    <div className="narrow">
      <div className="page-heading">
        <div>
          <p className="eyebrow">One connection. Your permission.</p>
          <h1>Connect Google Ads</h1>
          <p>
            Choose the advertising account you manage. You can disconnect and
            revoke access at any time.
          </p>
        </div>
      </div>
      <div className="panel connect-panel">
        <div className="step-head">
          <span className="step-number">1</span>
          <div>
            <h2>Connect through your browser</h2>
            <p>
              We request only the Google Ads scope. Your Google access is
              protected by Windows on this PC.
            </p>
          </div>
        </div>
        <code>https://www.googleapis.com/auth/adwords</code>
        {s.mock && (
          <div className="info">
            Mock mode opens a blank browser tab. Polling completes locally; no
            Google account is used.
          </div>
        )}
        {status === "pending" ? (
          <div className="connection-wait" role="status">
            <span className="spinner" />
            <div>
              <strong>Waiting for browser consent…</strong>
              <p>Return here after approving access · {expires}s remaining</p>
            </div>
            <button
              className="secondary"
              onClick={async () => {
                await run("google_cancel");
                setStatus("");
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="actions">
            <button disabled={busy} onClick={begin}>
              <Icon name="google" />
              {s.google_connected
                ? "Reconnect Google Ads"
                : "Connect Google Ads"}
            </button>
            {s.google_connected && (
              <span className="connection-ok">
                Connected {s.google_email && `as ${s.google_email}`}
              </span>
            )}
          </div>
        )}
        {["denied", "expired", "error"].includes(status) && (
          <p className="loss" role="status">
            {status === "denied"
              ? "Access was denied. You can try again when ready."
              : status === "expired"
                ? "This connection expired. Start a new connection."
                : "Connection interrupted. Check the message above and try again."}
          </p>
        )}
      </div>
      <div className="panel">
        <div className="step-head">
          <span className="step-number">2</span>
          <div>
            <h2>Select an Ads account</h2>
            <p>
              Manager accounts are shown with their client accounts. Choose a
              client account to work with.
            </p>
          </div>
        </div>
        {loading ? (
          <Skeleton />
        ) : !s.google_connected ? (
          <p className="muted">
            Connect Google Ads to see your available accounts.
          </p>
        ) : (
          <div className="account-list">
            {accounts?.map((a) => (
              <div
                key={a.customer_id}
                className={`account-row ${a.parent_manager_id ? "child-account" : ""}`}
              >
                <div>
                  <strong>{a.name}</strong>
                  <small>
                    {a.customer_id} · {a.currency} · {a.time_zone}
                    {a.parent_manager_id && ` · Manager ${a.parent_manager_id}`}
                  </small>
                </div>
                {a.is_manager ? (
                  <span className="badge">Manager</span>
                ) : (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => choose(a)}
                  >
                    {s.selection?.customer_id === a.customer_id
                      ? "Selected"
                      : "Use account"}
                  </button>
                )}
              </div>
            ))}
            {accounts?.length === 0 && (
              <p>
                No Google Ads accounts were returned. Check the connected Google
                account.
              </p>
            )}
            <button className="text-button" disabled={busy} onClick={load}>
              Refresh account list
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
