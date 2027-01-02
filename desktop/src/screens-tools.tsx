import { useEffect, useState, type FormEvent } from "react";
import type { Project, ScreenProps } from "./types";
import { Confirm, Empty, Field, Icon, Skeleton } from "./ui";
import { integer, money } from "./format";
import { validateDraft, type Draft } from "./wizard";
import { useT, type Key } from "./i18n";

export function Projects({ s, run, busy, go }: ScreenProps) {
  const [edit, setEdit] = useState<Partial<Project>>({}),
    [show, setShow] = useState(false),
    [deleting, setDeleting] = useState<Project | null>(null);
  const { t } = useT();
  async function save(e: FormEvent) {
    e.preventDefault();
    if (await run("save_project", edit)) {
      setShow(false);
      setEdit({});
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("projects.eyebrow")}</p>
          <h1>{t("projects.title")}</h1>
          <p>{t("projects.intro")}</p>
        </div>
        <button
          onClick={() => {
            setEdit({});
            setShow(true);
          }}
        >
          <Icon name="plus" />
          {t("projects.new")}
        </button>
      </div>
      {show && (
        <form className="panel form-panel" onSubmit={save}>
          <div className="panel-heading">
            <h2>{edit.id ? t("projects.edit") : t("projects.new")}</h2>
            <button
              type="button"
              className="text-button"
              onClick={() => setShow(false)}
            >
              {t("common.cancel")}
            </button>
          </div>
          <div className="form-grid">
            <Field label={t("projects.name")}>
              <input
                autoFocus
                required
                maxLength={150}
                value={edit.name || ""}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </Field>
            <Field label={t("projects.url")}>
              <input
                type="url"
                placeholder={t("projects.urlPlaceholder")}
                value={edit.program_url || ""}
                onChange={(e) =>
                  setEdit({ ...edit, program_url: e.target.value })
                }
              />
            </Field>
            <Field label={t("projects.network")}>
              <input
                value={edit.network || ""}
                onChange={(e) => setEdit({ ...edit, network: e.target.value })}
              />
            </Field>
            <Field label={t("projects.notes")}>
              <textarea
                rows={2}
                value={edit.commission_notes || ""}
                onChange={(e) =>
                  setEdit({ ...edit, commission_notes: e.target.value })
                }
              />
            </Field>
          </div>
          <button disabled={busy}>{t("projects.save")}</button>
        </form>
      )}
      {s.projects.length === 0 ? (
        <Empty
          title={t("projects.emptyTitle")}
          action={
            <button onClick={() => setShow(true)}>{t("projects.emptyAction")}</button>
          }
        >
          {t("projects.emptyBody")}
        </Empty>
      ) : (
        <div className="project-grid">
          {s.projects.map((p) => (
            <article className="panel project-card" key={p.id}>
              <div className="project-icon">
                <Icon name="grid" />
              </div>
              <h2>{p.name}</h2>
              <p className="muted">{p.network || t("projects.noNetwork")}</p>
              <p className="project-url">{p.program_url || t("projects.noUrl")}</p>
              <p>{p.commission_notes || t("projects.noNotes")}</p>
              <div className="linked-campaigns">
                <strong>{t("projects.linked")}</strong>
                {s.campaigns
                  .filter((c) => c.project_id === p.id)
                  .map((c) => (
                    <span key={c.campaign_id}>{c.name}</span>
                  ))}
                {!s.campaigns.some((c) => c.project_id === p.id) && (
                  <span className="muted">{t("projects.noneLinked")}</span>
                )}
              </div>
              <div className="actions">
                <button
                  className="secondary"
                  onClick={() => {
                    setEdit(p);
                    setShow(true);
                  }}
                >
                  {t("projects.editAction")}
                </button>
                <button
                  className="text-button"
                  onClick={() => go("Create campaign")}
                >
                  {t("projects.create")}
                </button>
                <button
                  className="icon-button loss"
                  aria-label={t("projects.deleteLabel", { name: p.name })}
                  onClick={() => setDeleting(p)}
                >
                  ×
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {deleting && (
        <Confirm
          title={t("projects.deleteTitle")}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await run("delete_project", { id: deleting.id });
            setDeleting(null);
          }}
        >
          <p>{t("projects.deleteBody", { name: deleting.name })}</p>
        </Confirm>
      )}
    </>
  );
}
type Keyword = {
  text: string;
  avg_monthly_searches: number | null;
  low_bid_micros: number | null;
  high_bid_micros: number | null;
  competition: string | null;
};
export function Keywords({ s, run, busy, go }: ScreenProps) {
  const [text, setText] = useState(""),
    [country, setCountry] = useState("US"),
    [language, setLanguage] = useState("en"),
    [rows, setRows] = useState<Keyword[] | null>(null);
  const keywords = text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const currency = s.selection?.currency || "USD";
  const { t, lang } = useT();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = await run<Keyword[]>("keyword_metrics", {
      keywords,
      country_code: country,
      language,
    });
    if (result) setRows(result);
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("keywords.eyebrow")}</p>
          <h1>{t("keywords.title")}</h1>
          <p>{t("keywords.intro")}</p>
        </div>
      </div>
      {!s.selection ? (
        <Empty
          title={t("keywords.needTitle")}
          action={
            <button onClick={() => go("Connect Google Ads")}>
              {t("keywords.needAction")}
            </button>
          }
        >
          {t("keywords.needBody")}
        </Empty>
      ) : (
        <>
          <form className="panel" onSubmit={submit}>
            <div className="keyword-form">
              <Field
                label={t("keywords.label")}
                hint={t("keywords.hint", { n: keywords.length })}
              >
                <textarea
                  rows={5}
                  required
                  value={text}
                  placeholder={t("keywords.placeholder")}
                  onChange={(e) => setText(e.target.value)}
                />
              </Field>
              <div>
                <Field label={t("keywords.country")}>
                  <input
                    maxLength={2}
                    pattern="[A-Z]{2}"
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value.toUpperCase())}
                  />
                </Field>
                <Field label={t("keywords.language")}>
                  <input
                    required
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  />
                </Field>
                <button
                  disabled={busy || !s.google_connected || keywords.length > 20}
                >
                  <Icon name="search" />
                  {busy ? t("keywords.looking") : t("keywords.lookup")}
                </button>
              </div>
            </div>
          </form>
          {busy ? (
            <div className="panel">
              <Skeleton />
            </div>
          ) : rows === null ? (
            <Empty title={t("keywords.startTitle")}>{t("keywords.startBody")}</Empty>
          ) : rows.length === 0 ? (
            <Empty title={t("keywords.emptyTitle")}>{t("keywords.emptyBody")}</Empty>
          ) : (
            <div className="panel table-panel">
              <div className="panel-heading">
                <h2>{t("keywords.results")}</h2>
                <span className="muted">
                  {country} · {language} · {currency}
                </span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("keywords.colKeyword")}</th>
                      <th>{t("keywords.colSearches")}</th>
                      <th>{t("keywords.colLow")}</th>
                      <th>{t("keywords.colHigh")}</th>
                      <th>{t("keywords.colCompetition")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((k, i) => (
                      <tr key={i}>
                        <th>{k.text}</th>
                        <td>{integer(k.avg_monthly_searches, lang)}</td>
                        <td>{money(k.low_bid_micros, currency, lang)}</td>
                        <td>{money(k.high_bid_micros, currency, lang)}</td>
                        <td>{k.competition || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
export function CreateCampaign({ s, run, busy, go }: ScreenProps) {
  const [step, setStep] = useState(0),
    [errors, setErrors] = useState<string[]>([]),
    [result, setResult] = useState<{
      campaign_id: string;
      status: string;
    } | null>(null);
  const [d, setD] = useState<Draft>({
    project_id: "",
    name: "",
    budget: "",
    country_code: "US",
    language: "en",
    keywords: [{ text: "", match: "EXACT" }],
    final_url: "",
    headlines: ["", "", ""],
    descriptions: ["", ""],
  });
  const { t } = useT();
  const patch = (v: Partial<Draft>) => setD({ ...d, ...v });
  useEffect(() => {
    document.querySelector("main")?.scrollTo(0, 0);
  }, [step]);
  function next() {
    const all = validateDraft(d);
    const relevant =
      step === 0
        ? all.filter((x) => /project|name|budget|country/.test(x))
        : all;
    if (relevant.length) {
      setErrors(relevant);
      return;
    }
    setErrors([]);
    setStep(step + 1);
  }
  async function create() {
    const all = validateDraft(d);
    if (all.length) {
      setErrors(all);
      return;
    }
    const r = await run<{ campaign_id: string; status: string }>(
      "create_campaign",
      {
        project_id: Number(d.project_id),
        name: d.name,
        budget: d.budget,
        country_code: d.country_code,
        language: d.language,
        keywords: d.keywords,
        ad: {
          final_url: d.final_url,
          headlines: d.headlines,
          descriptions: d.descriptions,
        },
      },
    );
    if (r) {
      setResult(r);
      await run("snapshot");
    }
  }
  function lines(
    key: "headlines" | "descriptions",
    min: number,
    max: number,
    limit: number,
  ) {
    return (
      <div className="asset-fields">
        <div className="panel-heading">
          <h3>
            {key === "headlines"
              ? t("wizard.headlinesTitle")
              : t("wizard.descriptionsTitle")}
          </h3>
          <small>
            {t("wizard.assetCount", { count: d[key].length, max, min })}
          </small>
        </div>
        {d[key].map((value, i) => (
          <div className="asset-row" key={i}>
            <Field
              label={t(
                key === "headlines" ? "wizard.headlineN" : "wizard.descriptionN",
                { n: i + 1 },
              )}
            >
              <input
                value={value}
                onChange={(e) =>
                  patch({
                    [key]: d[key].map((v, n) => (n === i ? e.target.value : v)),
                  })
                }
              />
            </Field>
            <span
              className={
                Array.from(value).length > limit ? "counter loss" : "counter"
              }
            >
              {Array.from(value).length}/{limit}
            </span>
            {d[key].length > min && (
              <button
                type="button"
                className="icon-button"
                aria-label={t(
                  key === "headlines"
                    ? "wizard.removeHeadline"
                    : "wizard.removeDescription",
                  { n: i + 1 },
                )}
                onClick={() =>
                  patch({ [key]: d[key].filter((_, n) => n !== i) })
                }
              >
                ×
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="secondary"
          disabled={d[key].length >= max}
          onClick={() => patch({ [key]: [...d[key], ""] })}
        >
          <Icon name="plus" />
          {key === "headlines"
            ? t("wizard.addHeadline")
            : t("wizard.addDescription")}
        </button>
      </div>
    );
  }
  if (!s.selection)
    return (
      <Empty
        title={t("wizard.needTitle")}
        action={
          <button onClick={() => go("Connect Google Ads")}>
            {t("wizard.connect")}
          </button>
        }
      >
        {t("wizard.needBody")}
      </Empty>
    );
  if (!s.projects.length)
    return (
      <Empty
        title={t("wizard.projectFirst")}
        action={<button onClick={() => go("Projects")}>{t("wizard.goProjects")}</button>}
      >
        {t("wizard.projectFirstBody")}
      </Empty>
    );
  if (result)
    return (
      <div className="success-panel panel">
        <Icon name="shield" size={48} />
        <p className="eyebrow">{t("wizard.created")}</p>
        <h1>{t("wizard.pausedTitle")}</h1>
        <p>{t("wizard.createdId", { name: d.name, id: result.campaign_id })}</p>
        <p>
          {t("wizard.createdBody")}
          <br />
          {t("wizard.createdBrake")}
        </p>
        <button onClick={() => go("Campaigns")}>{t("wizard.backToList")}</button>
      </div>
    );
  return (
    <div className="wizard">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("wizard.eyebrow")}</p>
          <h1>{t("wizard.title")}</h1>
          <p>{t("wizard.intro")}</p>
        </div>
        <span className="badge paused">{t("wizard.startsPaused")}</span>
      </div>
      <ol className="wizard-steps">
        {(
          ["wizard.stepTarget", "wizard.stepAd", "wizard.stepReview"] as const
        ).map((label, i) => (
            <li
              key={label}
              className={i === step ? "current" : i < step ? "complete" : ""}
            >
              <span>{i + 1}</span>
              {t(label)}
            </li>
          ),
        )}
      </ol>
      {errors.length > 0 && (
        <div className="error-banner" role="alert">
          <ul>
            {errors.map((x) => (
              <li key={x}>{t(x as Key)}</li>
            ))}
          </ul>
        </div>
      )}
      {step === 0 && (
        <div className="panel">
          <h2>{t("wizard.stepTarget")}</h2>
          <div className="form-grid">
            <Field label={t("wizard.projectLabel")}>
              <select
                value={d.project_id}
                onChange={(e) => {
                  const project = s.projects.find(
                    (p) => p.id === Number(e.target.value),
                  );
                  patch({
                    project_id: e.target.value,
                    final_url: project?.program_url || d.final_url,
                  });
                }}
              >
                <option value="">{t("wizard.chooseProject")}</option>
                {s.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("wizard.campaignName")}>
              <input
                value={d.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <Field
              label={t("wizard.dailyBudget", { currency: s.selection.currency })}
              hint={t("wizard.budgetHint")}
            >
              <input
                inputMode="decimal"
                value={d.budget}
                onChange={(e) => patch({ budget: e.target.value })}
              />
            </Field>
            <Field label={t("wizard.countryCode")}>
              <input
                maxLength={2}
                value={d.country_code}
                onChange={(e) =>
                  patch({ country_code: e.target.value.toUpperCase() })
                }
              />
            </Field>
            <Field label={t("wizard.languageCode")}>
              <input
                value={d.language}
                onChange={(e) => patch({ language: e.target.value })}
              />
            </Field>
          </div>
          <div className="info">
            <Icon name="shield" />
            {t("wizard.brakeInfo", {
              days: s.brake_days,
              zone: s.selection.time_zone,
            })}
          </div>
        </div>
      )}
      {step === 1 && (
        <>
          <div className="panel">
            <div className="panel-heading">
              <h2>{t("wizard.keywords")}</h2>
              <small>
                {t("wizard.keywordCount", { n: d.keywords.length })}
              </small>
            </div>
            {d.keywords.map((k, i) => (
              <div className="keyword-row" key={i}>
                <Field label={t("wizard.keywordN", { n: i + 1 })}>
                  <input
                    value={k.text}
                    onChange={(e) =>
                      patch({
                        keywords: d.keywords.map((v, n) =>
                          i === n ? { ...v, text: e.target.value } : v,
                        ),
                      })
                    }
                  />
                </Field>
                <Field label={t("wizard.matchN", { n: i + 1 })}>
                  <select
                    value={k.match}
                    onChange={(e) =>
                      patch({
                        keywords: d.keywords.map((v, n) =>
                          i === n
                            ? {
                                ...v,
                                match: e.target.value as "EXACT" | "PHRASE",
                              }
                            : v,
                        ),
                      })
                    }
                  >
                    <option value="EXACT">{t("wizard.exact")}</option>
                    <option value="PHRASE">{t("wizard.phrase")}</option>
                  </select>
                </Field>
                {d.keywords.length > 1 && (
                  <button
                    className="icon-button"
                    aria-label={t("wizard.removeKeyword", { n: i + 1 })}
                    onClick={() =>
                      patch({ keywords: d.keywords.filter((_, n) => n !== i) })
                    }
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            <button
              className="secondary"
              onClick={() =>
                patch({
                  keywords: [...d.keywords, { text: "", match: "EXACT" }],
                })
              }
            >
              {t("wizard.addKeyword")}
            </button>
          </div>
          <div className="panel">
            <h2>{t("wizard.oneAd")}</h2>
            <Field label={t("wizard.finalUrl")}>
              <input
                type="url"
                value={d.final_url}
                onChange={(e) => patch({ final_url: e.target.value })}
              />
            </Field>
            {lines("headlines", 3, 15, 30)}
            {lines("descriptions", 2, 4, 90)}
          </div>
        </>
      )}
      {step === 2 && (
        <div className="panel review-panel">
          <h2>{t("wizard.review")}</h2>
          <dl>
            <dt>{t("wizard.account")}</dt>
            <dd>
              {s.selection.name} · {s.selection.customer_id}
            </dd>
            <dt>{t("wizard.projectLabel")}</dt>
            <dd>
              {s.projects.find((p) => p.id === Number(d.project_id))?.name}
            </dd>
            <dt>{t("wizard.budgetLabel")}</dt>
            <dd>
              {d.budget} {s.selection.currency}
            </dd>
            <dt>{t("wizard.targeting")}</dt>
            <dd>
              {d.country_code} · {d.language}
            </dd>
            <dt>{t("wizard.keywords")}</dt>
            <dd>
              {d.keywords.map((k) => `${k.text} (${k.match})`).join(", ")}
            </dd>
            <dt>{t("wizard.finalUrl")}</dt>
            <dd>{d.final_url}</dd>
            <dt>{t("wizard.headlinesTitle")}</dt>
            <dd>{d.headlines.join(" | ")}</dd>
            <dt>{t("wizard.descriptionsTitle")}</dt>
            <dd>{d.descriptions.join(" · ")}</dd>
            <dt>{t("wizard.status")}</dt>
            <dd>{t("wizard.paused")}</dd>
            <dt>{t("wizard.brake")}</dt>
            <dd>{t("wizard.brakeOn", { n: s.brake_days })}</dd>
          </dl>
          <div className="info">{t("wizard.reviewInfo")}</div>
        </div>
      )}
      <div className="actions wizard-actions">
        <button
          className="secondary"
          disabled={busy}
          onClick={() => (step === 0 ? go("Campaigns") : setStep(step - 1))}
        >
          {step === 0 ? t("common.cancel") : t("common.back")}
        </button>
        {step < 2 ? (
          <button onClick={next}>
            {t("common.continue")}
            <Icon name="arrow" />
          </button>
        ) : (
          <button disabled={busy || !s.google_connected} onClick={create}>
            {busy ? t("wizard.creating") : t("wizard.createPaused")}
          </button>
        )}
      </div>
    </div>
  );
}
