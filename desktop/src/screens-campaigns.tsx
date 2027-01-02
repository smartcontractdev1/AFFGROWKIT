import { useState, type FormEvent } from "react";
import type { Campaign, ScreenProps } from "./types";
import { Badge, Confirm, DailyChart, Empty, Field, Icon, Stat } from "./ui";
import { integer, money, dateTime, recordedTotal } from "./format";
import { useT } from "./i18n";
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
  const { t, lang } = useT();
  const show = (micros: number | null | undefined) => money(micros, currency, lang);
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("campaigns.eyebrow")}</p>
          <h1>{t("campaigns.title")}</h1>
          <p>{t("campaigns.intro")}</p>
        </div>
        <button
          disabled={busy || !s.selection}
          onClick={() => go("Create campaign")}
        >
          <Icon name="plus" />
          {t("campaigns.create")}
        </button>
      </div>
      {!s.selection ? (
        <Empty
          title={t("campaigns.emptyTitle")}
          action={
            <button onClick={() => go("Connect Google Ads")}>
              {t("connect.connect")}
            </button>
          }
        >
          {t("campaigns.emptyBody")}
        </Empty>
      ) : (
        <>
          <div className="toolbar">
            <label className="period-select">
              {t("campaigns.period")}{" "}
              <select
                aria-label={t("campaigns.period")}
                value={s.period_days}
                disabled={busy || !s.google_connected}
                onChange={(e) => run("sync", { days: Number(e.target.value) })}
              >
                {[7, 30, 90].map((n) => (
                  <option key={n} value={n}>
                    {t("campaigns.lastN", { n })}
                  </option>
                ))}
              </select>
            </label>
            <div className="sync-info">
              <span>
                {t("campaigns.lastSynced", {
                  when: s.last_sync
                    ? dateTime(s.last_sync, lang)
                    : t("common.notSynced"),
                })}
              </span>
              <button
                className="secondary"
                disabled={busy || !s.google_connected}
                onClick={() => run("sync", { days: s.period_days })}
              >
                <Icon name="sync" />
                {busy ? t("common.working") : t("campaigns.syncNow")}
              </button>
            </div>
          </div>
          <div className="stats">
            <Stat
              label={t("campaigns.cost")}
              value={show(costTotal)}
              note={t("campaigns.costNote", {
                n: costs.length,
                known: costs.length,
                total: s.campaigns.length,
              })}
            />
            <Stat
              label={t("campaigns.commission")}
              value={show(commissionTotal)}
              note={t("campaigns.commissionNote", {
                n: commissions.length,
                known: commissions.length,
                total: s.campaigns.length,
              })}
            />
            <Stat
              label={t("campaigns.profit")}
              value={`${profitTotal !== null && profitTotal > 0 ? "+" : ""}${show(profitTotal)}`}
              tone={(profitTotal ?? 0) >= 0 ? "profit" : "loss"}
              note={t("campaigns.profitNote", {
                n: profits.length,
                known: profits.length,
                total: s.campaigns.length,
              })}
            />
          </div>
          <div className="panel table-panel">
            <div className="panel-heading">
              <h2>
                {t("campaigns.all")}{" "}
                <span className="count">{s.campaigns.length}</span>
              </h2>
              <input
                className="search-input"
                type="search"
                aria-label={t("campaigns.search")}
                placeholder={t("campaigns.searchPlaceholder")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {!s.campaigns.length ? (
              <Empty
                title={t("campaigns.noneTitle")}
                action={
                  <button onClick={() => go("Create campaign")}>
                    {t("campaigns.noneAction")}
                  </button>
                }
              >
                {t("campaigns.noneBody")}
              </Empty>
            ) : (
              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-label={t("campaigns.table")}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t("campaigns.colCampaign")}</th>
                      <th scope="col">{t("campaigns.colStatus")}</th>
                      <th scope="col">{t("campaigns.colBudget")}</th>
                      <th scope="col">{t("campaigns.colCost")}</th>
                      <th scope="col">{t("campaigns.colClicks")}</th>
                      <th scope="col">{t("campaigns.colImpressions")}</th>
                      <th scope="col">{t("campaigns.colCpc")}</th>
                      <th scope="col">{t("campaigns.colCommission")}</th>
                      <th scope="col">{t("campaigns.colProfit")}</th>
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
                              ?.name || t("campaigns.noProject")}
                            {c.brake_on && ` · ${t("campaigns.brakeOn")}`}
                          </small>
                        </th>
                        <td>
                          <Badge status={c.status} />
                        </td>
                        <td>{show(c.daily_budget_micros)}</td>
                        <td>{show(c.cost_micros)}</td>
                        <td>{integer(c.clicks, lang)}</td>
                        <td>{integer(c.impressions, lang)}</td>
                        <td>{show(c.avg_cpc_micros)}</td>
                        <td>{show(c.commission_micros)}</td>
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
                          {show(c.profit_micros)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && (
                  <p className="table-note">{t("campaigns.noMatch")}</p>
                )}
              </div>
            )}
            <p className="table-note">
              <Icon name="shield" />
              {t("campaigns.missingNote", { currency })}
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
  const { t, lang } = useT();
  const show = (micros: number | null | undefined) => money(micros, currency, lang);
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
        {t("detail.all")}
      </button>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {t("detail.eyebrow", {
              id: c.campaign_id,
              start: s.period_start || "-",
              end: s.period_end || "-",
            })}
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
          {c.status === "ENABLED" ? t("detail.pause") : t("detail.enable")}
        </button>
      </div>
      <div className="stats four">
        <Stat label={t("detail.cost")} value={show(c.cost_micros)} />
        <Stat label={t("detail.clicks")} value={integer(c.clicks, lang)} />
        <Stat label={t("detail.commission")} value={show(c.commission_micros)} />
        <Stat
          label={t("detail.profit")}
          value={show(c.profit_micros)}
          tone={(c.profit_micros ?? 0) >= 0 ? "profit" : "loss"}
        />
      </div>
      <div className="detail-grid">
        <div className="panel">
          <div className="panel-heading">
            <h2>{t("detail.daily")}</h2>
            <small>{t("detail.dayReport", { n: s.period_days })}</small>
          </div>
          <DailyChart daily={c.daily} currency={currency} />
          <div className="mini-stats">
            <span>
              {t("detail.impressions")} <strong>{integer(c.impressions, lang)}</strong>
            </span>
            <span>
              {t("detail.avgCpc")} <strong>{show(c.avg_cpc_micros)}</strong>
            </span>
          </div>
        </div>
        <div>
          <form className="panel" onSubmit={saveBudget}>
            <h2>{t("detail.budget")}</h2>
            <Field label={t("detail.amount", { currency })}>
              <input
                inputMode="decimal"
                required
                pattern="[0-9]+(\.[0-9]{1,6})?"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </Field>
            <button disabled={busy || !s.google_connected}>{t("detail.saveBudget")}</button>
          </form>
          <div className="panel">
            <h2>{t("detail.projectBrake")}</h2>
            <Field label={t("detail.linked")}>
              <select
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                <option value="">{t("detail.noProject")}</option>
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
              <span>{t("detail.renew")}</span>
            </label>
            <p className="help">
              {t("detail.help", {
                days: s.brake_days,
                zone: s.selection?.time_zone || "",
              })}
            </p>
            <div className="end-date">
              <Icon name="shield" />
              <span>
                {t("detail.endDate")}
                <strong>{c.end_date || "-"}</strong>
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
              {t("detail.saveLink")}
            </button>
          </div>
        </div>
      </div>
      {confirm && (
        <Confirm
          title={t("detail.enableTitle")}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            setConfirm(false);
            await run("campaign_status", {
              campaign_id: c.campaign_id,
              status: "ENABLED",
            });
          }}
        >
          <p>{t("detail.enableBody")}</p>
          <dl>
            <dt>{t("detail.campaign")}</dt>
            <dd>{c.name}</dd>
            <dt>{t("detail.budget")}</dt>
            <dd>{show(c.daily_budget_micros)}</dd>
            <dt>{t("detail.brake")}</dt>
            <dd>
              {c.brake_on
                ? t("detail.brakeOnDays", { n: s.brake_days })
                : t("detail.brakeOff")}
            </dd>
          </dl>
        </Confirm>
      )}
    </>
  );
}
