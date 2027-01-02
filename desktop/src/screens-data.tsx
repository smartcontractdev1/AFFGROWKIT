import { useState, type FormEvent } from "react";
import type { Commission, ScreenProps } from "./types";
import { Confirm, Empty, Field, Icon } from "./ui";
import { dateOnly, money } from "./format";
import { useT } from "./i18n";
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
  const { t, lang } = useT();
  const show = (micros: number | null | undefined) => money(micros, currency, lang);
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
        title={t("commissions.needTitle")}
        action={
          <button onClick={() => go("Connect Google Ads")}>
            {t("commissions.needAction")}
          </button>
        }
      >
        {t("commissions.needBody")}
      </Empty>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("commissions.eyebrow")}</p>
          <h1>{t("commissions.title")}</h1>
          <p>{t("commissions.intro", { currency })}</p>
        </div>
      </div>
      <div className="panel">
        <div
          className="tabs"
          role="tablist"
          aria-label={t("commissions.method")}
        >
          {["manual", "csv"].map((x) => (
            <button
              key={x}
              role="tab"
              aria-selected={tab === x}
              className={tab === x ? "selected" : ""}
              onClick={() => setTab(x)}
            >
              {x === "manual" ? t("commissions.manual") : t("commissions.csv")}
            </button>
          ))}
        </div>
        {tab === "manual" ? (
          <form onSubmit={add}>
            <div className="form-grid">
              <Field label={t("commissions.campaign")}>
                <select
                  required
                  value={campaign}
                  onChange={(e) => setCampaign(e.target.value)}
                >
                  <option value="">{t("commissions.chooseCampaign")}</option>
                  {s.campaigns.map((c) => (
                    <option key={c.campaign_id} value={c.campaign_id}>
                      {c.name} · {c.campaign_id}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("commissions.date")}>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field
                label={t("commissions.amount", { currency })}
                hint={t("commissions.amountHint")}
              >
                <input
                  inputMode="decimal"
                  required
                  pattern="-?[0-9]+(\.[0-9]{1,6})?"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </Field>
              <Field label={t("commissions.note")}>
                <input value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
            <button disabled={busy || !s.campaigns.length}>
              <Icon name="plus" />
              {t("commissions.add")}
            </button>
          </form>
        ) : (
          <div className="csv-import">
            <p>{t("commissions.csvHelp", { currency })}</p>
            <Field label={t("commissions.file")} hint={t("commissions.fileHint")}>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (file.size > 5_000_000) {
                      setText("");
                      setFileError("commissions.fileTooLarge");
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
                {t("commissions.fileTooLarge")}
              </p>
            )}
            <Field label={t("commissions.paste")}>
              <textarea
                rows={5}
                value={text}
                placeholder={t("commissions.sample")}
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
              {t("commissions.read")}
            </button>
            {headers.length > 0 && (
              <>
                <div className="form-grid mapping-grid">
                  {(["campaign", "date", "amount", "note"] as const).map(
                    (k) => (
                      <Field
                        key={k}
                        label={t(
                          k === "campaign"
                            ? "commissions.colCampaign"
                            : k === "date"
                              ? "commissions.colDate"
                              : k === "amount"
                                ? "commissions.colAmount"
                                : "commissions.colNote",
                        )}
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
                            <option value="">{t("commissions.noNote")}</option>
                          )}
                          {headers.map((h, i) => (
                            <option key={i} value={i}>
                              {t("commissions.columnN", { name: h, n: i + 1 })}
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
                  {t("commissions.preview")}
                </button>
              </>
            )}
            {preview && (
              <div className="import-preview">
                <h3>
                  {t("commissions.previewTitle", {
                    count: preview.count,
                    currency,
                  })}
                </h3>
                <p>
                  {t("commissions.previewShown", { n: preview.rows.length })}
                </p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{t("commissions.colId")}</th>
                        <th>{t("chart.date")}</th>
                        <th>{t("commissions.amountCol")}</th>
                        <th>{t("commissions.note")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r, i) => (
                        <tr key={i}>
                          <th>{r.campaign_id}</th>
                          <td>{r.date}</td>
                          <td>{show(r.amount_micros)}</td>
                          <td>{r.note || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button disabled={busy} onClick={() => setConfirmImport(true)}>
                  {t("commissions.importN", { n: preview.count })}
                </button>
              </div>
            )}
            {imported && (
              <div className="info" role="status">
                {t("commissions.imported")}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="panel table-panel">
        <div className="panel-heading">
          <h2>{t("commissions.all")}</h2>
          <span className="muted">
            {t("commissions.entries", { n: s.commissions.length, currency })}
          </span>
        </div>
        {!s.commissions.length ? (
          <Empty title={t("commissions.emptyTitle")}>
            {t("commissions.emptyBody")}
          </Empty>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("chart.date")}</th>
                  <th>{t("commissions.campaign")}</th>
                  <th>{t("commissions.amountCol")}</th>
                  <th>{t("commissions.note")}</th>
                  <th>
                    <span className="sr-only">{t("commissions.actions")}</span>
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
                    <td>{show(c.amount_micros)}</td>
                    <td className="note-cell">{c.note || "-"}</td>
                    <td>
                      <button
                        className="text-button loss"
                        onClick={() => setDeleting(c)}
                      >
                        {t("common.delete")}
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
          title={t("commissions.importTitle")}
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
            {t("commissions.importBody", { count: preview.count, currency })}
          </p>
        </Confirm>
      )}
      {deleting && (
        <Confirm
          title={t("commissions.deleteTitle")}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await run("commission_delete", { id: deleting.id });
            setDeleting(null);
          }}
        >
          <p>
            {t("commissions.deleteBody", {
              amount: show(deleting.amount_micros),
              date: deleting.date,
            })}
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
  const { t, lang, setLang } = useT();
  return (
    <div className="narrow">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("settings.eyebrow")}</p>
          <h1>{t("settings.title")}</h1>
          <p>{t("settings.intro")}</p>
        </div>
      </div>
      <section className="panel">
        <h2>{t("settings.language")}</h2>
        <p className="help">{t("settings.languageHint")}</p>
        <Field label={t("settings.language")}>
          <select
            aria-label={t("settings.language")}
            value={lang}
            onChange={(e) => void setLang(e.target.value as "vi" | "en")}
          >
            <option value="en">{t("settings.english")}</option>
            <option value="vi">{t("settings.vietnamese")}</option>
          </select>
        </Field>
      </section>
      <section className="panel">
        <h2>{t("telemetry.settingsTitle")}</h2>
        <p className="help">{t("telemetry.settingsBody")}</p>
        <div className="actions">
          <button
            type="button"
            className={s.telemetry_consent === "yes" ? "" : "secondary"}
            disabled={busy}
            onClick={() => run("telemetry_consent", { value: "yes" })}
          >
            {t("telemetry.yes")}
          </button>
          <button
            type="button"
            className={s.telemetry_consent === "no" ? "" : "secondary"}
            disabled={busy}
            onClick={() => run("telemetry_consent", { value: "no" })}
          >
            {t("telemetry.no")}
          </button>
        </div>
      </section>
      <section className="panel">
        <p className="eyebrow">{t("settings.account")}</p>
        <h2>{s.plan.code === "pro" ? t("settings.pro") : t("settings.free")}</h2>
        <p>
          {s.user?.email} ·{" "}
          {s.plan.expires_at
            ? t("settings.expires", {
                date: dateOnly(s.plan.expires_at, lang),
              })
            : t("settings.noExpiry")}
        </p>
        <p>{s.entitlements.ads ? t("settings.adsOn") : t("settings.adsOff")}</p>
        <button className="secondary" onClick={() => run("account_web")}>
          {s.entitlements.ads ? t("settings.manage") : t("settings.upgrade")}
        </button>
        <button
          className="text-button"
          disabled={busy}
          onClick={() => run("refresh_account")}
        >
          {t("settings.refresh")}
        </button>
      </section>
      <section className="panel">
        <h2>{t("settings.brake")}</h2>
        <p>{t("settings.brakeBody")}</p>
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            await run("brake_days", { days: Number(days) });
          }}
        >
          <Field label={t("settings.brakeDays")}>
            <input
              type="number"
              min={1}
              max={90}
              required
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </Field>
          <button disabled={busy}>{t("settings.saveBrake")}</button>
        </form>
      </section>
      <section className="panel">
        <h2>{t("settings.google")}</h2>
        <p>
          {s.google_connected
            ? t("settings.googleOn", { email: s.google_email || "" })
            : t("settings.googleOff")}
        </p>
        <p className="help">{t("settings.googleHelp")}</p>
        <div className="actions">
          <button
            className="secondary"
            onClick={() => go("Connect Google Ads")}
          >
            {s.google_connected
              ? t("settings.chooseAccount")
              : t("settings.connect")}
          </button>
          {s.google_connected && (
            <button
              className="secondary loss"
              disabled={busy}
              onClick={() => setConfirm("disconnect")}
            >
              {t("settings.disconnect")}
            </button>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>{t("settings.gateway")}</h2>
        <p>{t("settings.gatewayBody")}</p>
        <Field label={t("settings.gatewayUrl")}>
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
          {t("settings.saveGateway")}
        </button>
      </section>
      <section className="panel">
        <h2>{t("settings.export")}</h2>
        <p>{t("settings.exportBody")}</p>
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
          {t("settings.exportAction")}
        </button>
        {exported && (
          <div className="info" role="status">
            <div>
              {t("settings.exportSaved")}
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
        <h2>{t("settings.deleteAccount")}</h2>
        <p>{t("settings.deleteAccountBody")}</p>
        <button className="secondary loss" onClick={() => run("account_web")}>
          {t("settings.deleteOnWeb")}
        </button>
      </section>
      <section className="panel danger-panel">
        <h2>{t("settings.remove")}</h2>
        <p>{t("settings.removeBody")}</p>
        <Field label={t("settings.typeDelete")}>
          <input value={phrase} onChange={(e) => setPhrase(e.target.value)} />
        </Field>
        <button
          className="danger"
          disabled={busy || phrase !== "DELETE"}
          onClick={() => setConfirm("delete")}
        >
          {t("settings.removeAction")}
        </button>
      </section>
      {confirm && (
        <Confirm
          title={
            confirm === "delete"
              ? t("settings.confirmDelete")
              : confirm === "disconnect"
                ? t("settings.confirmDisconnect")
                : t("settings.confirmGateway")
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
              ? t("settings.confirmDeleteBody")
              : confirm === "disconnect"
                ? t("settings.confirmDisconnectBody")
                : t("settings.confirmGatewayBody")}
          </p>
        </Confirm>
      )}
    </div>
  );
}
