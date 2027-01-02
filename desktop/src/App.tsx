import { useEffect, useState } from "react";
import { useWorkspace } from "./state";
import { Brand, ErrorBanner, Icon, Skeleton } from "./ui";
import { Auth, Connect, AdsLocked } from "./screens-account";
import { Campaigns, CampaignDetail } from "./screens-campaigns";
import { Keywords, CreateCampaign } from "./screens-tools";
import { Projects } from "./screens-programs";
import { Commissions, Settings } from "./screens-data";
import { UpdateBanner } from "./update-banner";
import { useT, type Key } from "./i18n";
import { TelemetryPrompt } from "./telemetry-ui";
const pages: [string, string, Key][] = [
  ["Campaigns", "chart", "nav.campaigns"],
  ["Projects", "grid", "nav.projects"],
  ["Keyword lookup", "search", "nav.keywords"],
  ["Create campaign", "plus", "nav.create"],
  ["Commissions", "wallet", "nav.commissions"],
  ["Settings", "settings", "nav.settings"],
];
const screenKey: Record<string, Key> = {
  Campaigns: "nav.campaigns",
  Projects: "nav.projects",
  "Keyword lookup": "nav.keywords",
  "Create campaign": "nav.create",
  Commissions: "nav.commissions",
  Settings: "nav.settings",
  "Connect Google Ads": "connect.title",
};
export default function App() {
  const { s, error, busy, loading, run, dismiss } = useWorkspace();
  const { t, syncFromStore, resetToSystem } = useT();
  const [screen, setScreen] = useState("Campaigns"),
    [detail, setDetail] = useState("");
  useEffect(() => {
    if (loading) return;
    if (s?.signed_in) void syncFromStore();
    else resetToSystem();
  }, [loading, s?.signed_in, syncFromStore, resetToSystem]);
  const go = (page: string) => {
    dismiss(true);
    setDetail("");
    setScreen(page);
    document.querySelector("main")?.scrollTo(0, 0);
  };
  if (loading)
    return (
      <div className="boot">
        <Brand />
        <Skeleton />
      </div>
    );
  if (!s)
    return (
      <div className="boot">
        <Brand />
        {error && <ErrorBanner error={error} />}
        <p>{t("boot.storage")}</p>
      </div>
    );
  const notice = error || s.notice;
  if (!s.signed_in)
    return (
      <>
        {notice && (
          <div className="auth-error">
            <ErrorBanner error={notice} onDismiss={dismiss} />
          </div>
        )}
        <Auth s={s} run={run} busy={busy} />
      </>
    );
  const props = { s, run, busy, go };
  const selected = s.campaigns.find((c) => c.campaign_id === detail);
  return (
    <div className="app-shell">
      <a className="skip" href="#main">
        {t("common.skip")}
      </a>
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">{t("nav.myWorkspace")}</div>
        <nav aria-label={t("nav.workspace")}>
          {pages.map(([page, icon, label]) => (
            <button
              key={page}
              className={screen === page ? "selected" : ""}
              aria-current={screen === page ? "page" : undefined}
              onClick={() => go(page)}
            >
              <Icon name={icon} />
              {t(label)}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-label">
            <Icon name="shield" />
            <span>
              {t("nav.stored")}
              <small>{t("nav.privateWorkspace")}</small>
            </span>
          </div>
          <div className="user-chip">
            <span>{s.user?.email[0]?.toUpperCase()}</span>
            <div>
              {s.user?.email}
              <small>{t("nav.solo")}</small>
            </div>
          </div>
          <button
            className="text-button"
            disabled={busy}
            onClick={() => run("logout")}
          >
            {t("common.signOut")}
          </button>
        </div>
      </aside>
      <div className="workspace">
        {s.telemetry_consent === null && (
          <TelemetryPrompt
            onChoose={(value) => void run("telemetry_consent", { value })}
          />
        )}
        <UpdateBanner />
        <header className="app-header">
          <div className="breadcrumb">
            {t("nav.crumbRoot")} <span>/</span>
            <strong>
              {detail ? t("nav.detail") : t(screenKey[screen] || "nav.campaigns")}
            </strong>
          </div>
          <div className="header-account">
            <span
              className={`connection-dot ${s.google_connected ? "connected" : ""}`}
            />
            <div>
              <strong>{s.selection?.name || t("nav.noAccount")}</strong>
              <small>
                {s.selection
                  ? `${s.selection.customer_id} · ${s.selection.currency}`
                  : t("nav.connectHint")}
              </small>
            </div>
            <button
              className="secondary compact"
              onClick={() => go("Connect Google Ads")}
            >
              {s.selection ? t("common.switch") : t("common.connect")}
            </button>
          </div>
        </header>
        {s.mock && (
          <div className="mock-bar">
            <span>
              <strong>{t("mock.name")}</strong> {t("mock.banner")}
            </span>
            <label>
              {t("mock.scenarioLabel")}{" "}
              <select
                aria-label={t("mock.scenario")}
                value={s.scenario}
                onChange={(e) =>
                  run("mock_scenario", { scenario: e.target.value })
                }
              >
                {(
                  [
                    "normal",
                    "offline",
                    "quota_exceeded",
                    "google_auth_revoked",
                    "denied",
                    "expired",
                    "google_error",
                    "forbidden_locked",
                  ] as const
                ).map((x) => (
                  <option key={x} value={x}>
                    {t(`mock.${x}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {busy && (
          <div
            className="progress-line"
            role="status"
            aria-label={t("nav.working")}
          />
        )}
        <main id="main" tabIndex={-1}>
          {notice && (
            <ErrorBanner
              error={notice}
              onReconnect={() => go("Connect Google Ads")}
              onDismiss={dismiss}
            />
          )}
          <div aria-busy={busy}>
            {!s.entitlements.ads &&
            [
              "Campaigns",
              "Keyword lookup",
              "Create campaign",
              "Connect Google Ads",
            ].includes(screen) ? (
              <AdsLocked run={run} />
            ) : screen === "Campaigns" ? (
              selected ? (
                <CampaignDetail
                  key={selected.campaign_id}
                  {...props}
                  campaign={selected}
                />
              ) : (
                <Campaigns {...props} onDetail={(id) => setDetail(id)} />
              )
            ) : screen === "Projects" ? (
              <Projects {...props} />
            ) : screen === "Keyword lookup" ? (
              <Keywords {...props} />
            ) : screen === "Create campaign" ? (
              <CreateCampaign {...props} />
            ) : screen === "Commissions" ? (
              <Commissions {...props} />
            ) : screen === "Settings" ? (
              <Settings {...props} />
            ) : (
              <Connect {...props} />
            )}
          </div>
          <footer className="workspace-footer">
            <span>
              <Icon name="computer" size={15} />
              {t("nav.footerLocal")}
            </span>
            <span>{t("nav.footerBeta", { version: s.app_version || "" })}</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
