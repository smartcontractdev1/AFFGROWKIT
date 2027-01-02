import { useEffect, useState } from "react";
import type { Account, ScreenProps } from "./types";
import { Field, Icon, Skeleton } from "./ui";
import { useT } from "./i18n";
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
  const { t } = useT();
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
          <p className="eyebrow">{t("connect.eyebrow")}</p>
          <h1>{t("connect.title")}</h1>
          <p>{t("connect.intro")}</p>
        </div>
      </div>
      <div className="panel connect-panel">
        <div className="step-head">
          <span className="step-number">1</span>
          <div>
            <h2>{t("connect.step1")}</h2>
            <p>{t("connect.step1Body")}</p>
          </div>
        </div>
        <code>https://www.googleapis.com/auth/adwords</code>
        {s.mock && (
          <div className="info">{t("mock.connectInfo")}</div>
        )}
        {status === "pending" ? (
          <div className="connection-wait" role="status">
            <span className="spinner" />
            <div>
              <strong>{t("connect.waiting")}</strong>
              <p>{t("connect.remaining", { n: expires })}</p>
            </div>
            <button
              className="secondary"
              onClick={async () => {
                await run("google_cancel");
                setStatus("");
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        ) : (
          <div className="actions">
            <button disabled={busy} onClick={begin}>
              <Icon name="google" />
              {s.google_connected
                ? t("connect.reconnect")
                : t("connect.connect")}
            </button>
            {s.google_connected && (
              <span className="connection-ok">
                {s.google_email
                  ? t("connect.connectedAs", { email: s.google_email })
                  : t("connect.connected")}
              </span>
            )}
          </div>
        )}
        {["denied", "expired", "error"].includes(status) && (
          <p className="loss" role="status">
            {status === "denied"
              ? t("connect.denied")
              : status === "expired"
                ? t("connect.expired")
                : t("connect.interrupted")}
          </p>
        )}
      </div>
      <div className="panel">
        <div className="step-head">
          <span className="step-number">2</span>
          <div>
            <h2>{t("connect.step2")}</h2>
            <p>{t("connect.step2Body")}</p>
          </div>
        </div>
        {loading ? (
          <Skeleton />
        ) : !s.google_connected ? (
          <p className="muted">{t("connect.needConnect")}</p>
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
                    {a.parent_manager_id &&
                      ` · ${t("connect.managerOf", { id: a.parent_manager_id })}`}
                  </small>
                </div>
                {a.is_manager ? (
                  <span className="badge">{t("common.manager")}</span>
                ) : (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => choose(a)}
                  >
                    {s.selection?.customer_id === a.customer_id
                      ? t("common.selected")
                      : t("connect.useAccount")}
                  </button>
                )}
              </div>
            ))}
            {accounts?.length === 0 && (
              <p>{t("connect.empty")}</p>
            )}
            <button className="text-button" disabled={busy} onClick={load}>
              {t("connect.refresh")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
