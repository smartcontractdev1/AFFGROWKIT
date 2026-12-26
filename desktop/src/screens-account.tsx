import { useEffect, useState } from "react";
import type { Account, ScreenProps } from "./types";
import { Field, Icon, Skeleton } from "./ui";
export { Auth, AdsLocked } from "./auth-browser";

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
