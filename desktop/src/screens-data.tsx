import { useState, type FormEvent } from "react";
import type { Commission, ScreenProps } from "./types";
import { Confirm, Empty, Field, Icon } from "./ui";
import { money } from "./format";
type ImportPreview = {
  preview_id: string;
  count: number;
  rows: {
    campaign_id: string;
    date: string;
    amount_micros: number;
    note: string;
  }[];
};
export function Commissions({ s, run, busy, go }: ScreenProps) {
  const [campaign, setCampaign] = useState(""),
    [date, setDate] = useState(
      s.period_end || new Date().toISOString().slice(0, 10),
    ),
    [amount, setAmount] = useState(""),
    [note, setNote] = useState(""),
    [tab, setTab] = useState("manual"),
    [text, setText] = useState(""),
    [headers, setHeaders] = useState<string[]>([]),
    [mapping, setMapping] = useState({
      campaign: 0,
      date: 1,
      amount: 2,
      note: null as number | null,
    }),
    [preview, setPreview] = useState<ImportPreview | null>(null),
    [confirmImport, setConfirmImport] = useState(false),
    [deleting, setDeleting] = useState<Commission | null>(null),
    [imported, setImported] = useState(false),
    [fileError, setFileError] = useState("");
  const currency = s.selection?.currency || "USD";
  async function add(e: FormEvent) {
    e.preventDefault();
    if (
      await run("commission_add", { campaign_id: campaign, date, amount, note })
    ) {
      setAmount("");
      setNote("");
    }
  }
  async function inspect() {
    setPreview(null);
    setImported(false);
    const r = await run<{ headers: string[] }>("csv_inspect", { text });
    if (r) {
      setHeaders(r.headers);
      const find = (rx: RegExp, fallback: number) => {
        const i = r.headers.findIndex((h) => rx.test(h));
        return i < 0 ? fallback : i;
      };
      setMapping({
        campaign: find(/campaign/i, 0),
        date: find(/date/i, 1),
        amount: find(/amount|commission/i, 2),
        note:
          r.headers.findIndex((h) => /note/i.test(h)) >= 0
            ? r.headers.findIndex((h) => /note/i.test(h))
            : null,
      });
    }
  }
  if (!s.selection)
    return (
      <Empty
        title="Choose an Ads account first"
        action={
          <button onClick={() => go("Connect Google Ads")}>
            Choose account
          </button>
        }
      >
        Commissions belong to a campaign and use its Ads account currency.
      </Empty>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">The other half of performance</p>
          <h1>Record what you earn.</h1>
          <p>
            Enter or import commissions in {currency}, the selected account
            currency. Currency conversion is not supported in v1.
          </p>
        </div>
      </div>
      <div className="panel">
        <div
          className="tabs"
          role="tablist"
          aria-label="Commission entry method"
        >
          {["manual", "csv"].map((x) => (
            <button
              key={x}
              role="tab"
              aria-selected={tab === x}
              className={tab === x ? "selected" : ""}
              onClick={() => setTab(x)}
            >
              {x === "manual" ? "Manual entry" : "CSV import"}
            </button>
          ))}
        </div>
        {tab === "manual" ? (
          <form onSubmit={add}>
            <div className="form-grid">
              <Field label="Campaign">
                <select
                  required
                  value={campaign}
                  onChange={(e) => setCampaign(e.target.value)}
                >
                  <option value="">Choose a campaign</option>
                  {s.campaigns.map((c) => (
                    <option key={c.campaign_id} value={c.campaign_id}>
                      {c.name} · {c.campaign_id}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Commission date">
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field
                label={`Amount (${currency})`}
                hint="Use a negative amount for a refund. A recorded zero is valid."
              >
                <input
                  inputMode="decimal"
                  required
                  pattern="-?[0-9]+(\.[0-9]{1,6})?"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </Field>
              <Field label="Note">
                <input value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
            <button disabled={busy || !s.campaigns.length}>
              <Icon name="plus" />
              Add commission
            </button>
          </form>
        ) : (
          <div className="csv-import">
            <p>
              Required: campaign ID, date (YYYY-MM-DD), amount in {currency}.
              Optional: note. Imports add rows, including duplicates; preview
              before confirming.
            </p>
            <Field
              label="Choose a CSV file"
              hint="UTF-8, comma separated, headers required, up to 5 MB and 10,000 rows."
            >
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (file.size > 5_000_000) {
                      setText("");
                      setFileError("CSV files must be smaller than 5 MB.");
                      return;
                    }
                    setFileError("");
                    setText(await file.text());
                    setHeaders([]);
                    setPreview(null);
                    setImported(false);
                  }
                }}
              />
            </Field>
            {fileError && (
              <p className="loss" role="alert">
                {fileError}
              </p>
            )}
            <Field label="Or paste CSV">
              <textarea
                rows={5}
                value={text}
                placeholder={
                  "campaign_id,date,amount,note\n10011,2026-12-25,120.50,Affiliate payout"
                }
                onChange={(e) => {
                  setText(e.target.value);
                  setHeaders([]);
                  setPreview(null);
                  setImported(false);
                }}
              />
            </Field>
            <button
              className="secondary"
              disabled={busy || !text.trim()}
              onClick={inspect}
            >
              Read columns
            </button>
            {headers.length > 0 && (
              <>
                <div className="form-grid mapping-grid">
                  {(["campaign", "date", "amount", "note"] as const).map(
                    (k) => (
                      <Field
                        key={k}
                        label={
                          k === "campaign"
                            ? "Campaign ID column"
                            : `${k[0].toUpperCase() + k.slice(1)} column`
                        }
                      >
                        <select
                          value={mapping[k] ?? ""}
                          onChange={(e) => {
                            setMapping({
                              ...mapping,
                              [k]:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            });
                            setPreview(null);
                          }}
                        >
                          {k === "note" && (
                            <option value="">No note column</option>
                          )}
                          {headers.map((h, i) => (
                            <option key={i} value={i}>
                              {h} (column {i + 1})
                            </option>
                          ))}
                        </select>
                      </Field>
                    ),
                  )}
                </div>
                <button
                  disabled={busy}
                  onClick={async () => {
                    const r = await run<ImportPreview>("import_preview", {
                      text,
                      mapping,
                    });
                    if (r) setPreview(r);
                  }}
                >
                  Preview import
                </button>
              </>
            )}
            {preview && (
              <div className="import-preview">
                <h3>
                  Preview · {preview.count} rows in {currency}
                </h3>
                <p>
                  First {preview.rows.length} rows shown. No data has been
                  imported yet.
                </p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Campaign ID</th>
                        <th>Date</th>
                        <th>Amount</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r, i) => (
                        <tr key={i}>
                          <th>{r.campaign_id}</th>
                          <td>{r.date}</td>
                          <td>{money(r.amount_micros, currency)}</td>
                          <td>{r.note || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button disabled={busy} onClick={() => setConfirmImport(true)}>
                  Import {preview.count} rows
                </button>
              </div>
            )}
            {imported && (
              <div className="info" role="status">
                Import completed. The commissions are now included in campaign
                profit for their dates.
              </div>
            )}
          </div>
        )}
      </div>
      <div className="panel table-panel">
        <div className="panel-heading">
          <h2>All recorded commissions</h2>
          <span className="muted">
            {s.commissions.length} entries · {currency}
          </span>
        </div>
        {!s.commissions.length ? (
          <Empty title="No commissions recorded">
            Add a commission when you receive a payout. Until then, campaign
            profit stays “-”.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Campaign</th>
                  <th>Amount</th>
                  <th>Note</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.commissions.map((c) => (
                  <tr key={c.id}>
                    <th>{c.date}</th>
                    <td>
                      {s.campaigns.find((x) => x.campaign_id === c.campaign_id)
                        ?.name || c.campaign_id}
                    </td>
                    <td>{money(c.amount_micros, currency)}</td>
                    <td className="note-cell">{c.note || "-"}</td>
                    <td>
                      <button
                        className="text-button loss"
                        onClick={() => setDeleting(c)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {confirmImport && preview && (
        <Confirm
          title="Import these commissions?"
          onCancel={() => setConfirmImport(false)}
          onConfirm={async () => {
            setConfirmImport(false);
            if (
              await run("import_commit", { preview_id: preview.preview_id })
            ) {
              setPreview(null);
              setImported(true);
            }
          }}
        >
          <p>
            Add {preview.count} rows to this account in {currency}? This is
            additive; existing entries and duplicates are not removed.
          </p>
        </Confirm>
      )}
      {deleting && (
        <Confirm
          title="Delete commission?"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await run("commission_delete", { id: deleting.id });
            setDeleting(null);
          }}
        >
          <p>
            Remove the {money(deleting.amount_micros, currency)} entry dated{" "}
            {deleting.date} from this PC?
          </p>
        </Confirm>
      )}
    </>
  );
}
export function Settings({ s, run, busy, go }: ScreenProps) {
  const [days, setDays] = useState(String(s.brake_days)),
    [url, setUrl] = useState(s.gateway_url),
    [confirm, setConfirm] = useState(""),
    [phrase, setPhrase] = useState(""),
    [exported, setExported] = useState<{
      json_path: string;
      zip_path: string;
    } | null>(null);
  return (
    <div className="narrow">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your workspace. Your choices.</p>
          <h1>Settings</h1>
          <p>Data lives on this PC. Google requests go through your gateway.</p>
        </div>
      </div>
      <section className="panel">
        <p className="eyebrow">Your account</p>
        <h2>{s.plan.code === "pro" ? "Pro" : "Free"} plan</h2>
        <p>
          {s.user?.email} ·{" "}
          {s.plan.expires_at
            ? `Expires ${new Date(s.plan.expires_at).toLocaleDateString()}`
            : "No expiry"}
        </p>
        <p>
          {s.entitlements.ads
            ? "Google Ads tools are included."
            : "Projects, commissions and export are available. Google Ads tools require Pro."}
        </p>
        <button className="secondary" onClick={() => run("account_web")}>
          {s.entitlements.ads
            ? "Manage account on the web"
            : "Upgrade on app.affgrowkit.com"}
        </button>
        <button
          className="text-button"
          disabled={busy}
          onClick={() => run("refresh_account")}
        >
          Refresh plan & quota
        </button>
      </section>
      <section className="panel">
        <h2>Safety brake</h2>
        <p>
          For braked, enabled campaigns, each successful sync extends the end
          date to account today + N days, only when it moves later. New
          campaigns start with the brake on.
        </p>
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            await run("brake_days", { days: Number(days) });
          }}
        >
          <Field label="Brake days (1–90)">
            <input
              type="number"
              min={1}
              max={90}
              required
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </Field>
          <button disabled={busy}>Save brake days</button>
        </form>
      </section>
      <section className="panel">
        <h2>Google Ads connection</h2>
        <p>
          {s.google_connected
            ? `Connected ${s.google_email || ""}`
            : "Google Ads is disconnected."}
        </p>
        <p className="help">
          Disconnect revokes access. If offline, reconnect to the gateway before
          trying again. Locally cached data remains available for export.
        </p>
        <div className="actions">
          <button
            className="secondary"
            onClick={() => go("Connect Google Ads")}
          >
            {s.google_connected
              ? "Choose another Ads account"
              : "Connect Google Ads"}
          </button>
          {s.google_connected && (
            <button
              className="secondary loss"
              disabled={busy}
              onClick={() => setConfirm("disconnect")}
            >
              Disconnect Google Ads
            </button>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>Gateway</h2>
        <p>
          Changing origin signs you out. Credentials are scoped to each gateway
          and are never forwarded automatically to a new origin.
        </p>
        <Field label="Gateway URL">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Field>
        <button
          className="secondary"
          disabled={busy || url === s.gateway_url}
          onClick={() => setConfirm("gateway")}
        >
          Save gateway & sign out
        </button>
      </section>
      <section className="panel">
        <h2>Export your local data</h2>
        <p>
          Save a JSON file and a ZIP with CSV tables and JSON. Includes
          projects, campaigns, daily metrics, commissions, account selection,
          settings and sync history. Credentials are never included.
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
          <Icon name="file" />
          Export all data
        </button>
        {exported && (
          <div className="info" role="status">
            <div>
              Export saved.
              <p className="file-path">
                {exported.json_path}
                <br />
                {exported.zip_path}
              </p>
            </div>
          </div>
        )}
      </section>
      <section className="panel danger-panel">
        <h2>Delete account</h2>
        <p>
          Manage account deletion on the Account page of our web app. Export
          your local data first. Disconnect Google Ads here first if you want to
          revoke access. Existing campaigns keep their status and end dates.
        </p>
        <button className="secondary loss" onClick={() => run("account_web")}>
          Delete account on the web
        </button>
      </section>
      <section className="panel danger-panel">
        <h2>Remove local data from this PC</h2>
        <p>
          Remove the current workspace files and its stored credentials from
          this PC. Your web account stays active. Export first if you need a
          copy.
        </p>
        <Field label="Type DELETE">
          <input value={phrase} onChange={(e) => setPhrase(e.target.value)} />
        </Field>
        <button
          className="danger"
          disabled={busy || phrase !== "DELETE"}
          onClick={() => setConfirm("delete")}
        >
          Remove local data from this PC
        </button>
      </section>
      {confirm && (
        <Confirm
          title={
            confirm === "delete"
              ? "Permanently remove this local workspace?"
              : confirm === "disconnect"
                ? "Revoke Google Ads access?"
                : "Change gateway and sign out?"
          }
          danger={confirm === "delete"}
          onCancel={() => setConfirm("")}
          onConfirm={async () => {
            const action = confirm;
            setConfirm("");
            if (action === "delete") {
              await run("remove_local_data", { confirmation: phrase });
              setPhrase("");
            } else if (action === "disconnect") {
              await run("disconnect");
            } else {
              await run("gateway", { url });
            }
          }}
        >
          <p>
            {confirm === "delete"
              ? "This cannot be undone. Current-workspace files and credentials will be removed from this PC. Your web account and other local workspaces stay active. Existing Google Ads campaigns keep their status, budgets and end dates."
              : confirm === "disconnect"
                ? "This revokes AffGrowKit’s Google access. It does not pause your campaigns; their existing status and end date remain in effect."
                : "The current session will be cleared before the new gateway is used. You will need to sign in again."}
          </p>
        </Confirm>
      )}
    </div>
  );
}
