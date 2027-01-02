import { useEffect, useState } from "react";
import type { ScreenProps } from "./types";
import { Empty, Field } from "./ui";
import { decimal, integer } from "./format";
import { useT, type Key } from "./i18n";

const STATUSES = [
  "DRAFT",
  "PASSED",
  "FAILED",
  "READY",
  "APPLIED",
  "APPROVED",
  "CAMPAIGNING",
  "RETIRED",
  "REJECTED",
] as const;

const REJECTS = [
  "POLICY_RESTRICTED",
  "LOW_COMMISSION",
  "SHORT_COOKIE",
  "LOW_SEARCH_TRAFFIC",
  "NOT_APPROVED",
  "HIGH_MIN_PAYOUT",
  "NO_PAYPAL",
  "COUNTRY_NOT_ALLOWED",
  "PROGRAM_CLOSED",
  "HIGH_BREAKEVEN_CPC",
  "HARD_NETWORK_SIGNUP",
  "OTHER",
] as const;

type Kind = "text" | "number" | "lines" | "json" | "bool" | "select";
type Spec = { name: string; kind: Kind; options?: readonly string[] };

const TABS: [string, Spec[]][] = [
  [
    "link",
    [
      { name: "website_url", kind: "text" },
      { name: "domain", kind: "text" },
      { name: "aff_signup_url", kind: "text" },
      { name: "aff_dashboard_url", kind: "text" },
      { name: "referral_url", kind: "text" },
      { name: "landing_url", kind: "text" },
      { name: "ads_url", kind: "text" },
      { name: "pricing_url", kind: "text" },
      { name: "logo_url", kind: "text" },
      { name: "image_url", kind: "text" },
      { name: "coupon_code", kind: "text" },
      {
        name: "coupon_discount_mode",
        kind: "select",
        options: ["PERCENT", "MONEY", "DYNAMIC"],
      },
      { name: "coupon_discount", kind: "text" },
      { name: "coupon_item", kind: "text" },
    ],
  ],
  [
    "overview",
    [
      { name: "project_name", kind: "text" },
      { name: "project_age", kind: "number" },
      { name: "niche", kind: "text" },
      { name: "platform", kind: "text" },
      {
        name: "program_type",
        kind: "select",
        options: ["AFFILIATE_TRADITIONAL", "SAAS_RECURRING", "ECOMMERCE_PHYSICAL"],
      },
      { name: "product_type", kind: "select", options: ["physical", "digital"] },
      { name: "keyword_exact", kind: "text" },
      { name: "secondary_keywords", kind: "lines" },
      { name: "traffic_primary", kind: "number" },
      { name: "cpc_primary", kind: "number" },
      { name: "cpc_campaign_bid", kind: "number" },
      { name: "monthly_traffic", kind: "text" },
      { name: "traffic_score", kind: "number" },
      {
        name: "traffic_trend",
        kind: "select",
        options: ["NEW", "INCREASING", "DECREASING", "STABLE"],
      },
      { name: "traffic_data", kind: "json" },
      { name: "tier_cpc", kind: "json" },
      { name: "notes", kind: "text" },
      { name: "affiliate_contact_email", kind: "text" },
      { name: "support_email", kind: "text" },
      { name: "ad_headlines", kind: "text" },
      { name: "ad_descriptions", kind: "text" },
      { name: "retired_reason", kind: "text" },
      { name: "affiliate_closed_at", kind: "text" },
      { name: "ads_banned_at", kind: "text" },
      { name: "ads_banned_topics", kind: "lines" },
      { name: "reject_code", kind: "select", options: REJECTS },
      { name: "reject_reason", kind: "text" },
    ],
  ],
  [
    "commission",
    [
      { name: "avg_commission_rate", kind: "number" },
      { name: "commission_flat", kind: "number" },
      {
        name: "commission_type",
        kind: "select",
        options: ["ONE_TIME", "RECURRING_1Y", "RECURRING_2Y", "RECURRING_3Y", "LIFETIME"],
      },
      { name: "avg_order_value", kind: "number" },
      { name: "cookie_days", kind: "number" },
      { name: "min_payout", kind: "text" },
      {
        name: "payout_schedule",
        kind: "select",
        options: [
          "Hàng tuần",
          "Nhiều lần một tuần",
          "Hai tuần một lần",
          "Hàng tháng",
          "Hàng quý",
          "Theo yêu cầu",
        ],
      },
      { name: "payout_delay_days", kind: "number" },
      { name: "commission_hold_days", kind: "number" },
      { name: "payout_day_of_month", kind: "number" },
      {
        name: "payout_weekday",
        kind: "select",
        options: ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"],
      },
      { name: "payout_methods", kind: "lines" },
      { name: "ship_to_countries", kind: "lines" },
      { name: "ship_to_worldwide", kind: "bool" },
      { name: "ship_excluded_countries", kind: "lines" },
      { name: "regional_stores", kind: "json" },
      { name: "signup_options", kind: "json" },
      { name: "hh_min", kind: "text" },
      { name: "cpc_breakeven", kind: "text" },
    ],
  ],
  [
    "portal",
    [
      { name: "report_currency", kind: "text" },
      { name: "orders_count", kind: "number" },
      { name: "actual_earnings", kind: "number" },
      { name: "total_sales", kind: "number" },
      { name: "amount_paid", kind: "number" },
      { name: "amount_pending", kind: "number" },
      { name: "amount_approved", kind: "number" },
      { name: "referrals_clicks", kind: "number" },
      { name: "last_synced_at", kind: "text" },
      { name: "sync_status", kind: "text" },
      { name: "report_data_at", kind: "text" },
      { name: "report_screenshot", kind: "text" },
    ],
  ],
];

const READ_ONLY = new Set(["domain", "hh_min", "cpc_breakeven"]);

type ProgramRow = {
  id: number;
  project_name: string | null;
  domain: string | null;
  platform: string | null;
  niche: string | null;
  status: string;
  avg_commission_rate: number | null;
  commission_flat: number | null;
  avg_order_value: number | null;
  cookie_days: number | null;
  traffic_primary: number | null;
  cpc_primary: number | null;
  campaign_count: number;
  profit_micros: number | null;
  locked: boolean;
  next_statuses: string[];
};

type ProgramPage = {
  items: ProgramRow[];
  total: number;
  page: number;
  page_size: number;
  counts: Record<string, number>;
  networks: string[];
  always_editable: string[];
};

type Detail = ProgramRow & {
  always_editable?: string[];
  [key: string]: unknown;
};

function textOf(value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

function commissionLabel(
  row: ProgramRow,
  locale: "en" | "vi",
): string {
  if (row.avg_commission_rate != null)
    return `${decimal(row.avg_commission_rate, locale)}%`;
  if (row.commission_flat != null) return decimal(row.commission_flat, locale);
  return "-";
}

export function Projects({ run, busy }: ScreenProps) {
  const { t, lang } = useT();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [network, setNetwork] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ProgramPage | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState("link");
  const [form, setForm] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  async function load(nextPage = page) {
    const result = await run<ProgramPage>(
      "list_programs",
      {
        q,
        status,
        platform: network,
        page: nextPage,
        page_size: 50,
        sort: "name",
      },
      true,
    );
    if (result) setData(result);
  }

  useEffect(() => {
    let alive = true;
    Promise.resolve(
      run<ProgramPage>(
        "list_programs",
        { q, status, platform: network, page, page_size: 50, sort: "name" },
        true,
      ),
    ).then((result) => {
      if (alive && result) setData(result);
    });
    return () => {
      alive = false;
    };
  }, [q, status, network, page, run]);

  function openDetail(row: Detail) {
    setCreating(false);
    setDetail(row);
    setTab("link");
    setFormError("");
    const next: Record<string, string> = {};
    for (const [, specs] of TABS) {
      for (const spec of specs) next[spec.name] = textOf(row[spec.name]);
    }
    setForm(next);
  }

  async function openRow(id: number) {
    const row = await run<Detail>("get_program", { id }, true);
    if (row) openDetail(row);
  }

  function openNew() {
    setCreating(true);
    setDetail(null);
    setTab("overview");
    setFormError("");
    setForm({});
  }

  const locked = !creating && detail?.locked === true;
  const always = detail?.always_editable ?? data?.always_editable ?? [];
  const open = creating || detail != null;

  function disabled(name: string) {
    if (READ_ONLY.has(name)) return true;
    return locked && !always.includes(name);
  }

  function valueFor(spec: Spec, raw: string): unknown {
    const text = raw.trim();
    if (!text) return null;
    if (spec.kind === "number") return Number(text);
    if (spec.kind === "bool") return text === "true";
    if (spec.kind === "lines")
      return text
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
    if (spec.kind === "json") return JSON.parse(text) as unknown;
    return text;
  }

  async function save() {
    setFormError("");
    const fields: Record<string, unknown> = {};
    try {
      for (const [, specs] of TABS) {
        for (const spec of specs) {
          if (disabled(spec.name) || READ_ONLY.has(spec.name)) continue;
          fields[spec.name] = valueFor(spec, form[spec.name] ?? "");
        }
      }
    } catch {
      setFormError(t("programs.fields.traffic_data"));
      return;
    }
    const saved = creating
      ? await run<Detail>("create_program", { fields })
      : await run<Detail>("update_program", { id: detail?.id, fields });
    if (saved) {
      openDetail(saved);
      setCreating(false);
      await load();
    }
  }

  async function move(next: string) {
    if (!detail) return;
    const saved = await run<Detail>("change_program_status", {
      id: detail.id,
      status: next,
      reject_code: form.reject_code ?? "",
      reject_reason: form.reject_reason ?? "",
    });
    if (saved) {
      openDetail(saved);
      await load();
    }
  }

  async function remove() {
    if (!detail) return;
    const saved = await run("delete_program", { id: detail.id });
    if (saved) {
      setDetail(null);
      setCreating(false);
      await load();
    }
  }

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (data?.page_size || 50)));

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("programs.eyebrow")}</p>
          <h1>{t("programs.title")}</h1>
          <p>{t("programs.intro")}</p>
        </div>
        <button onClick={openNew}>{t("programs.new")}</button>
      </div>
      <div className="status-filters" role="toolbar" aria-label={t("programs.columns.status")}>
        <button
          className={status === "" ? "badge good" : "badge"}
          onClick={() => {
            setStatus("");
            setPage(1);
          }}
        >
          {t("programs.allStatuses")} {total}
        </button>
        {STATUSES.map((code) => (
          <button
            key={code}
            className={status === code ? "badge good" : "badge"}
            onClick={() => {
              setStatus(code);
              setPage(1);
            }}
          >
            {t(`programs.status.${code}` as Key)} {data?.counts?.[code] ?? 0}
          </button>
        ))}
      </div>
      <div className="panel table-panel">
        <div className="panel-heading">
          <input
            className="search-input"
            type="search"
            aria-label={t("programs.search")}
            placeholder={t("programs.searchPlaceholder")}
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
          <label>
            <span className="muted">{t("programs.network")}</span>
            <select
              aria-label={t("programs.network")}
              value={network}
              onChange={(event) => {
                setNetwork(event.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("programs.allNetworks")}</option>
              {(data?.networks ?? []).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <Empty title={q || status || network ? t("programs.noMatches") : t("programs.emptyTitle")}>
            {t("programs.emptyBody")}
          </Empty>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("programs.columns.name")}</th>
                  <th>{t("programs.columns.network")}</th>
                  <th>{t("programs.columns.niche")}</th>
                  <th>{t("programs.columns.status")}</th>
                  <th>{t("programs.columns.commission")}</th>
                  <th>{t("programs.columns.aov")}</th>
                  <th>{t("programs.columns.cookie")}</th>
                  <th>{t("programs.columns.keyword")}</th>
                  <th>{t("programs.columns.campaigns")}</th>
                  <th>{t("programs.columns.profit")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="program-row" onClick={() => openRow(row.id)}>
                    <td>
                      <strong>{row.project_name || "-"}</strong>
                      <small>{row.domain || "-"}</small>
                    </td>
                    <td>{row.platform || "-"}</td>
                    <td>{row.niche || "-"}</td>
                    <td>
                      <span className={row.status === "CAMPAIGNING" ? "badge good" : "badge"}>
                        {t(`programs.status.${row.status}` as Key)}
                      </span>
                    </td>
                    <td>{commissionLabel(row, lang)}</td>
                    <td>{decimal(row.avg_order_value, lang)}</td>
                    <td>{integer(row.cookie_days, lang)}</td>
                    <td>
                      {integer(row.traffic_primary, lang)} / {decimal(row.cpc_primary, lang)}
                    </td>
                    <td>{integer(row.campaign_count, lang)}</td>
                    <td>{decimal(row.profit_micros, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="table-note">
          <button
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
          >
            {t("programs.prev")}
          </button>
          {t("programs.page", { page })}
          <button
            disabled={page >= pages}
            onClick={() => setPage((current) => current + 1)}
          >
            {t("programs.next")}
          </button>
        </p>
      </div>
      {open && (
        <dialog open className="program-dialog" aria-label={t("programs.title")}>
          <h2>{form.project_name || detail?.project_name || t("programs.new")}</h2>
          {locked && (
            <p className="lock-note" role="status">
              {t("programs.locked")}
            </p>
          )}
          <div className="program-tabs">
            {TABS.map(([name]) => (
              <button
                key={name}
                className={tab === name ? "badge good" : "badge"}
                onClick={() => setTab(name)}
              >
                {t(`programs.tabs.${name}` as Key)}
              </button>
            ))}
          </div>
          <div className="program-grid">
            {TABS.find(([name]) => name === tab)?.[1].map((spec) => (
              <Field key={spec.name} label={t(`programs.fields.${spec.name}` as Key)}>
                {spec.kind === "select" ? (
                  <select
                    aria-label={t(`programs.fields.${spec.name}` as Key)}
                    disabled={disabled(spec.name)}
                    value={form[spec.name] ?? ""}
                    onChange={(event) =>
                      setForm({ ...form, [spec.name]: event.target.value })
                    }
                  >
                    <option value="">{t("programs.boolUnset")}</option>
                    {spec.options?.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : spec.kind === "bool" ? (
                  <select
                    aria-label={t(`programs.fields.${spec.name}` as Key)}
                    disabled={disabled(spec.name)}
                    value={form[spec.name] ?? ""}
                    onChange={(event) =>
                      setForm({ ...form, [spec.name]: event.target.value })
                    }
                  >
                    <option value="">{t("programs.boolUnset")}</option>
                    <option value="true">{t("programs.boolYes")}</option>
                    <option value="false">{t("programs.boolNo")}</option>
                  </select>
                ) : spec.kind === "json" ? (
                  <textarea
                    aria-label={t(`programs.fields.${spec.name}` as Key)}
                    disabled={disabled(spec.name)}
                    value={form[spec.name] ?? ""}
                    onChange={(event) =>
                      setForm({ ...form, [spec.name]: event.target.value })
                    }
                  />
                ) : (
                  <input
                    aria-label={t(`programs.fields.${spec.name}` as Key)}
                    disabled={disabled(spec.name) || busy}
                    value={
                      READ_ONLY.has(spec.name) && !form[spec.name]
                        ? "-"
                        : (form[spec.name] ?? "")
                    }
                    onChange={(event) =>
                      setForm({ ...form, [spec.name]: event.target.value })
                    }
                  />
                )}
              </Field>
            ))}
          </div>
          {tab === "overview" && detail && (
            <div className="actions">
              {detail.next_statuses.map((next) => (
                <button key={next} type="button" onClick={() => move(next)}>
                  {t(`programs.status.${next}` as Key)}
                </button>
              ))}
            </div>
          )}
          {tab === "commission" && (
            <p className="muted">{t("programs.later")}</p>
          )}
          {formError && <p role="alert">{formError}</p>}
          <div className="actions">
            <button type="button" disabled={busy} onClick={save}>
              {t("programs.save")}
            </button>
            {detail && detail.campaign_count === 0 && (
              <button type="button" onClick={remove}>
                {t("programs.delete")}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setDetail(null);
                setCreating(false);
              }}
            >
              {t("programs.close")}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
