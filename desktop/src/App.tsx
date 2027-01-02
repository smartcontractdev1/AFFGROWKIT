import { useState } from "react";
import { useWorkspace } from "./state";
import { Brand, ErrorBanner, Icon, Skeleton } from "./ui";
import { Auth, Connect, AdsLocked } from "./screens-account";
import { Campaigns, CampaignDetail } from "./screens-campaigns";
import { Projects, Keywords, CreateCampaign } from "./screens-tools";
import { Commissions, Settings } from "./screens-data";
import { UpdateBanner } from "./update-banner";
const pages = [
  ["Campaigns", "chart"],
  ["Projects", "grid"],
  ["Keyword lookup", "search"],
  ["Create campaign", "plus"],
  ["Commissions", "wallet"],
  ["Settings", "settings"],
];
export default function App() {
  const { s, error, busy, loading, run, dismiss } = useWorkspace();
  const [screen, setScreen] = useState("Campaigns"),
    [detail, setDetail] = useState("");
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
        <p>
          Close and reopen the app after checking local storage permissions.
        </p>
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
        Skip to workspace
      </a>
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">MY WORKSPACE</div>
        <nav aria-label="Workspace">
          {pages.map(([page, icon]) => (
            <button
              key={page}
              className={screen === page ? "selected" : ""}
              aria-current={screen === page ? "page" : undefined}
              onClick={() => go(page)}
            >
              <Icon name={icon} />
              {page}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-label">
            <Icon name="shield" />
            <span>
              Stored on this PC<small>Private workspace</small>
            </span>
          </div>
          <div className="user-chip">
            <span>{s.user?.email[0]?.toUpperCase()}</span>
            <div>
              {s.user?.email}
              <small>Solo workspace</small>
            </div>
          </div>
          <button
            className="text-button"
            disabled={busy}
            onClick={() => run("logout")}
          >
            Sign out
          </button>
        </div>
      </aside>
      <div className="workspace">
        <UpdateBanner />
        <header className="app-header">
          <div className="breadcrumb">
            My workspace <span>/</span>
            <strong>{detail ? "Campaign detail" : screen}</strong>
          </div>
          <div className="header-account">
            <span
              className={`connection-dot ${s.google_connected ? "connected" : ""}`}
            />
            <div>
              <strong>{s.selection?.name || "No Ads account selected"}</strong>
              <small>
                {s.selection
                  ? `${s.selection.customer_id} · ${s.selection.currency}`
                  : "Connect Google Ads to get started"}
              </small>
            </div>
            <button
              className="secondary compact"
              onClick={() => go("Connect Google Ads")}
            >
              {s.selection ? "Switch" : "Connect"}
            </button>
          </div>
        </header>
        {s.mock && (
          <div className="mock-bar">
            <span>
              <strong>MOCK GATEWAY</strong> Example data only · no Google Ads
              requests
            </span>
            <label>
              Test scenario{" "}
              <select
                aria-label="Mock scenario"
                value={s.scenario}
                onChange={(e) =>
                  run("mock_scenario", { scenario: e.target.value })
                }
              >
                {[
                  "normal",
                  "offline",
                  "quota_exceeded",
                  "google_auth_revoked",
                  "denied",
                  "expired",
                  "google_error",
                  "forbidden_locked",
                ].map((x) => (
                  <option key={x} value={x}>
                    {x.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {busy && (
          <div className="progress-line" role="status" aria-label="Working" />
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
              Local data · Windows protected credentials
            </span>
            <span>Private beta · v0.1.1</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
