import { useState, type FormEvent } from "react";
import type { Campaign, ScreenProps } from "./types";
import { Badge, Confirm, DailyChart, Empty, Field, Icon, Stat } from "./ui";
import { integer, money, dateLabel, recordedTotal } from "./format";
export function Campaigns({
  s,
  run,
  busy,
  go,
  onDetail,
}: { onDetail: (id: string) => void } & ScreenProps) {
  const [query, setQuery] = useState("");
  const currency = s.selection?.currency || "USD";
  const rows = s.campaigns.filter((c) =>
    c.name.toLowerCase().includes(query.toLowerCase()),
  );
  const costs = s.campaigns.filter((c) => c.cost_micros !== null);
  const commissions = s.campaigns.filter((c) => c.commission_micros !== null);
  const profits = s.campaigns.filter(
    (c) => c.cost_micros !== null && c.commission_micros !== null,
  );
  const costTotal = recordedTotal(costs.map((c) => c.cost_micros));
  const commissionTotal = recordedTotal(
    commissions.map((c) => c.commission_micros),
  );
  const profitTotal = recordedTotal(profits.map((c) => c.profit_micros));
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Campaign performance</p>
          <h1>Your campaigns, in perspective.</h1>
          <p>Connect what you spend with what you earn.</p>
        </div>
        <button
          disabled={busy || !s.selection}
          onClick={() => go("Create campaign")}
        >
          <Icon name="plus" />
          Create campaign
        </button>
      </div>
      {!s.selection ? (
        <Empty
          title="Your workspace starts here"
          action={
            <button onClick={() => go("Connect Google Ads")}>
              Connect Google Ads
            </button>
          }
        >
          Connect your own Ads account to see campaign performance. New
          campaigns are always created paused.
        </Empty>
      ) : (
        <>
          <div className="toolbar">
            <label className="period-select">
              Report period{" "}
              <select
                aria-label="Report period"
                value={s.period_days}
                disabled={busy || !s.google_connected}
                onChange={(e) => run("sync", { days: Number(e.target.value) })}
              >
                {[7, 30, 90].map((n) => (
                  <option key={n} value={n}>
                    Last {n} days
                  </option>
                ))}
              </select>
            </label>
            <div className="sync-info">
              <span>Last synced {dateLabel(s.last_sync)}</span>
              <button
                className="secondary"
                disabled={busy || !s.google_connected}
                onClick={() => run("sync", { days: s.period_days })}
              >
                <Icon name="sync" />
                {busy ? "Working…" : "Sync now"}
              </button>
            </div>
          </div>
          <div className="stats">
            <Stat
              label="Campaign cost"
              value={money(costTotal, currency)}
              note={`${costs.length} of ${s.campaigns.length} campaigns with cost data`}
            />
            <Stat
              label="Recorded commissions"
              value={money(commissionTotal, currency)}
              note={`${commissions.length} of ${s.campaigns.length} campaigns with commission data`}
            />
            <Stat
              label="Profit / loss"
              value={`${profitTotal !== null && profitTotal > 0 ? "+" : ""}${money(profitTotal, currency)}`}
              tone={(profitTotal ?? 0) >= 0 ? "profit" : "loss"}
              note={`${profits.length} of ${s.campaigns.length} campaigns have both cost and commission`}
            />
          </div>
          <div className="panel table-panel">
            <div className="panel-heading">
              <h2>
                All campaigns{" "}
                <span className="count">{s.campaigns.length}</span>
              </h2>
              <input
                className="search-input"
                type="search"
                aria-label="Search campaigns"
                placeholder="Search campaigns…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {!s.campaigns.length ? (
              <Empty
                title="No campaigns yet"
                action={
                  <button onClick={() => go("Create campaign")}>
                    Create a paused campaign
                  </button>
                }
              >
                Sync your account or create your first Search campaign from a
                project.
              </Empty>
            ) : (
              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Campaign performance table"
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Campaign</th>
                      <th scope="col">Status</th>
                      <th scope="col">Daily budget</th>
                      <th scope="col">Cost</th>
                      <th scope="col">Clicks</th>
                      <th scope="col">Impressions</th>
                      <th scope="col">Avg CPC</th>
                      <th scope="col">Commission</th>
                      <th scope="col">Profit / loss</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.campaign_id}>
                        <th scope="row">
                          <button
                            className="campaign-name"
                            onClick={() => onDetail(c.campaign_id)}
                          >
                            {c.name}
                          </button>
                          <small>
                            {s.projects.find((p) => p.id === c.project_id)
                              ?.name || "No project linked"}
                            {c.brake_on && " · Brake on"}
                          </small>
                        </th>
                        <td>
                          <Badge status={c.status} />
                        </td>
                        <td>{money(c.daily_budget_micros, currency)}</td>
                        <td>{money(c.cost_micros, currency)}</td>
                        <td>{integer(c.clicks)}</td>
                        <td>{integer(c.impressions)}</td>
                        <td>{money(c.avg_cpc_micros, currency)}</td>
                        <td>{money(c.commission_micros, currency)}</td>
                        <td
                          className={
                            c.profit_micros == null
                              ? ""
                              : c.profit_micros >= 0
                                ? "profit"
                                : "loss"
                          }
                        >
                          {c.profit_micros != null && c.profit_micros > 0
                            ? "+"
                            : ""}
                          {money(c.profit_micros, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && (
                  <p className="table-note">No campaigns match this search.</p>
                )}
              </div>
            )}
            <p className="table-note">
              <Icon name="shield" />
              Missing Google metrics and unrecorded commissions are shown as
              “-”. Commissions use the account currency ({currency}).
            </p>
          </div>
        </>
      )}
    </>
  );
}
export function CampaignDetail({
  s,
  run,
  busy,
  go,
  campaign: c,
}: ScreenProps & { campaign: Campaign }) {
  const currency = s.selection!.currency;
  const [budget, setBudget] = useState(
      c.daily_budget_micros == null ? "" : String(c.daily_budget_micros / 1e6),
    ),
    [project, setProject] = useState(String(c.project_id || "")),
    [brake, setBrake] = useState(c.brake_on),
    [confirm, setConfirm] = useState(false);
  async function saveBudget(e: FormEvent) {
    e.preventDefault();
    await run("campaign_budget", {
      campaign_id: c.campaign_id,
      amount: budget,
    });
  }
  return (
    <>
      <button className="back-button" onClick={() => go("Campaigns")}>
        <Icon name="back" />
        All campaigns
      </button>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            Campaign {c.campaign_id} · {s.period_start} — {s.period_end}
          </p>
          <h1>{c.name}</h1>
          <div className="actions">
            <Badge status={c.status} />
            <span className="muted">
              {c.channel} · {currency}
            </span>
          </div>
        </div>
        <button
          disabled={busy || !s.google_connected}
          className={c.status === "ENABLED" ? "secondary" : ""}
          onClick={() =>
            c.status === "ENABLED"
              ? run("campaign_status", {
                  campaign_id: c.campaign_id,
                  status: "PAUSED",
                })
              : setConfirm(true)
          }
        >
          {c.status === "ENABLED" ? "Pause campaign" : "Enable campaign"}
        </button>
      </div>
      <div className="stats four">
        <Stat label="Cost" value={money(c.cost_micros, currency)} />
        <Stat label="Clicks" value={integer(c.clicks)} />
        <Stat label="Commission" value={money(c.commission_micros, currency)} />
        <Stat
          label="Profit / loss"
          value={money(c.profit_micros, currency)}
          tone={(c.profit_micros ?? 0) >= 0 ? "profit" : "loss"}
        />
      </div>
      <div className="detail-grid">
        <div className="panel">
          <div className="panel-heading">
            <h2>Daily performance</h2>
            <small>{s.period_days} day report</small>
          </div>
          <DailyChart daily={c.daily} currency={currency} />
          <div className="mini-stats">
            <span>
              Impressions <strong>{integer(c.impressions)}</strong>
            </span>
            <span>
              Avg CPC <strong>{money(c.avg_cpc_micros, currency)}</strong>
            </span>
          </div>
        </div>
        <div>
          <form className="panel" onSubmit={saveBudget}>
            <h2>Daily budget</h2>
            <Field label={`Amount (${currency})`}>
              <input
                inputMode="decimal"
                required
                pattern="[0-9]+(\.[0-9]{1,6})?"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </Field>
            <button disabled={busy || !s.google_connected}>Save budget</button>
          </form>
          <div className="panel">
            <h2>Project & safety brake</h2>
            <Field label="Linked project">
              <select
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                <option value="">No project</option>
                {s.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <label className="check-field">
              <input
                type="checkbox"
                checked={brake}
                onChange={(e) => setBrake(e.target.checked)}
              />
              <span>Renew the safety end date on sync</span>
            </label>
            <p className="help">
              When enabled and braked, the end date extends to today +{" "}
              {s.brake_days} days in {s.selection?.time_zone}. Turning this off
              stops renewals; it does not remove the existing end date.
            </p>
            <div className="end-date">
              <Icon name="shield" />
              <span>
                Current end date<strong>{c.end_date || "-"}</strong>
              </span>
            </div>
            <button
              className="secondary"
              disabled={busy || (brake && !s.google_connected)}
              onClick={() =>
                run("link_brake", {
                  campaign_id: c.campaign_id,
                  project_id: project ? Number(project) : null,
                  brake_on: brake,
                })
              }
            >
              Save project & brake
            </button>
          </div>
        </div>
      </div>
      {confirm && (
        <Confirm
          title="Enable this campaign?"
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            setConfirm(false);
            await run("campaign_status", {
              campaign_id: c.campaign_id,
              status: "ENABLED",
            });
          }}
        >
          <p>This can start spending in your Google Ads account.</p>
          <dl>
            <dt>Campaign</dt>
            <dd>{c.name}</dd>
            <dt>Daily budget</dt>
            <dd>{money(c.daily_budget_micros, currency)}</dd>
            <dt>Safety brake</dt>
            <dd>{c.brake_on ? `On · ${s.brake_days} days` : "Off"}</dd>
          </dl>
        </Confirm>
      )}
    </>
  );
}
