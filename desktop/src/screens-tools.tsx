import { useEffect, useState, type FormEvent } from "react";
import type { Project, ScreenProps } from "./types";
import { Confirm, Empty, Field, Icon, Skeleton } from "./ui";
import { integer, money } from "./format";
import { validateDraft, type Draft } from "./wizard";

export function Projects({ s, run, busy, go }: ScreenProps) {
  const [edit, setEdit] = useState<Partial<Project>>({}),
    [show, setShow] = useState(false),
    [deleting, setDeleting] = useState<Project | null>(null);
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
          <p className="eyebrow">Affiliate programs</p>
          <h1>A home for every project.</h1>
          <p>
            Your programs and notes, linked to the campaigns that promote them.
          </p>
        </div>
        <button
          onClick={() => {
            setEdit({});
            setShow(true);
          }}
        >
          <Icon name="plus" />
          New project
        </button>
      </div>
      {show && (
        <form className="panel form-panel" onSubmit={save}>
          <div className="panel-heading">
            <h2>{edit.id ? "Edit project" : "New project"}</h2>
            <button
              type="button"
              className="text-button"
              onClick={() => setShow(false)}
            >
              Cancel
            </button>
          </div>
          <div className="form-grid">
            <Field label="Project name">
              <input
                autoFocus
                required
                maxLength={150}
                value={edit.name || ""}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </Field>
            <Field label="Affiliate program URL">
              <input
                type="url"
                placeholder="https://"
                value={edit.program_url || ""}
                onChange={(e) =>
                  setEdit({ ...edit, program_url: e.target.value })
                }
              />
            </Field>
            <Field label="Network">
              <input
                value={edit.network || ""}
                onChange={(e) => setEdit({ ...edit, network: e.target.value })}
              />
            </Field>
            <Field label="Commission notes">
              <textarea
                rows={2}
                value={edit.commission_notes || ""}
                onChange={(e) =>
                  setEdit({ ...edit, commission_notes: e.target.value })
                }
              />
            </Field>
          </div>
          <button disabled={busy}>Save project</button>
        </form>
      )}
      {s.projects.length === 0 ? (
        <Empty
          title="Your first project starts here"
          action={<button onClick={() => setShow(true)}>Add a project</button>}
        >
          Add an affiliate program before creating a Search campaign.
        </Empty>
      ) : (
        <div className="project-grid">
          {s.projects.map((p) => (
            <article className="panel project-card" key={p.id}>
              <div className="project-icon">
                <Icon name="grid" />
              </div>
              <h2>{p.name}</h2>
              <p className="muted">{p.network || "No network added"}</p>
              <p className="project-url">{p.program_url || "No program URL"}</p>
              <p>{p.commission_notes || "No commission notes yet."}</p>
              <div className="linked-campaigns">
                <strong>Linked campaigns</strong>
                {s.campaigns
                  .filter((c) => c.project_id === p.id)
                  .map((c) => (
                    <span key={c.campaign_id}>{c.name}</span>
                  ))}
                {!s.campaigns.some((c) => c.project_id === p.id) && (
                  <span className="muted">
                    None yet · Link from campaign detail
                  </span>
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
                  Edit project
                </button>
                <button
                  className="text-button"
                  onClick={() => go("Create campaign")}
                >
                  Create campaign
                </button>
                <button
                  className="icon-button loss"
                  aria-label={`Delete ${p.name}`}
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
          title="Delete project?"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await run("delete_project", { id: deleting.id });
            setDeleting(null);
          }}
        >
          <p>
            Delete “{deleting.name}” from this PC? Campaigns and commissions
            remain, but the project link will be removed.
          </p>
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
          <p className="eyebrow">Keyword Planner</p>
          <h1>Research before you launch.</h1>
          <p>
            Search volume and bid ranges for your target country. Estimates are
            not a guarantee of results.
          </p>
        </div>
      </div>
      {!s.selection ? (
        <Empty
          title="Choose an Ads account first"
          action={
            <button onClick={() => go("Connect Google Ads")}>
              Choose account
            </button>
          }
        >
          Keyword estimates use your selected Ads account currency.
        </Empty>
      ) : (
        <>
          <form className="panel" onSubmit={submit}>
            <div className="keyword-form">
              <Field
                label="Keywords"
                hint={`${keywords.length} / 20 · One keyword per line`}
              >
                <textarea
                  rows={5}
                  required
                  value={text}
                  placeholder={"affiliate tools\nworkspace software"}
                  onChange={(e) => setText(e.target.value)}
                />
              </Field>
              <div>
                <Field label="Country code">
                  <input
                    maxLength={2}
                    pattern="[A-Z]{2}"
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value.toUpperCase())}
                  />
                </Field>
                <Field label="Language">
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
                  {busy ? "Looking up…" : "Look up keywords"}
                </button>
              </div>
            </div>
          </form>
          {busy ? (
            <div className="panel">
              <Skeleton />
            </div>
          ) : rows === null ? (
            <Empty title="Start with a few keywords">
              Enter up to 20 keywords to see search volume and low/high bid
              estimates.
            </Empty>
          ) : rows.length === 0 ? (
            <Empty title="No keyword estimates returned">
              Try another keyword or country. Missing estimates are not zero.
            </Empty>
          ) : (
            <div className="panel table-panel">
              <div className="panel-heading">
                <h2>Keyword estimates</h2>
                <span className="muted">
                  {country} · {language} · {currency}
                </span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Keyword</th>
                      <th>Monthly searches</th>
                      <th>Low bid</th>
                      <th>High bid</th>
                      <th>Competition</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((k, i) => (
                      <tr key={i}>
                        <th>{k.text}</th>
                        <td>{integer(k.avg_monthly_searches)}</td>
                        <td>{money(k.low_bid_micros, currency)}</td>
                        <td>{money(k.high_bid_micros, currency)}</td>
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
          <h3>{key === "headlines" ? "Headlines" : "Descriptions"}</h3>
          <small>
            {d[key].length} / {max} · minimum {min}
          </small>
        </div>
        {d[key].map((value, i) => (
          <div className="asset-row" key={i}>
            <Field
              label={`${key === "headlines" ? "Headline" : "Description"} ${i + 1}`}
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
                aria-label={`Remove ${key} ${i + 1}`}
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
          Add {key === "headlines" ? "headline" : "description"}
        </button>
      </div>
    );
  }
  if (!s.selection)
    return (
      <Empty
        title="Choose an Ads account first"
        action={
          <button onClick={() => go("Connect Google Ads")}>
            Connect Google Ads
          </button>
        }
      >
        Your campaign will be created in the selected account.
      </Empty>
    );
  if (!s.projects.length)
    return (
      <Empty
        title="Create a project first"
        action={<button onClick={() => go("Projects")}>Go to projects</button>}
      >
        Every new campaign starts with an affiliate project.
      </Empty>
    );
  if (result)
    return (
      <div className="success-panel panel">
        <Icon name="shield" size={48} />
        <p className="eyebrow">Created successfully</p>
        <h1>Your campaign is PAUSED.</h1>
        <p>
          {d.name} · Campaign {result.campaign_id}
        </p>
        <p>
          It will not spend until you explicitly enable it from campaign detail.
          <br />
          The safety brake is on by default.
        </p>
        <button onClick={() => go("Campaigns")}>Return to campaigns</button>
      </div>
    );
  return (
    <div className="wizard">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Create a Search campaign</p>
          <h1>A deliberate start.</h1>
          <p>
            New campaigns are always created PAUSED. You decide when to enable
            them.
          </p>
        </div>
        <span className="badge paused">Starts paused</span>
      </div>
      <ol className="wizard-steps">
        {["Project & targeting", "Keywords & ad", "Review & create"].map(
          (label, i) => (
            <li
              key={label}
              className={i === step ? "current" : i < step ? "complete" : ""}
            >
              <span>{i + 1}</span>
              {label}
            </li>
          ),
        )}
      </ol>
      {errors.length > 0 && (
        <div className="error-banner" role="alert">
          <ul>
            {errors.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {step === 0 && (
        <div className="panel">
          <h2>Project & targeting</h2>
          <div className="form-grid">
            <Field label="Project">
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
                <option value="">Choose a project</option>
                {s.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Campaign name">
              <input
                value={d.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <Field
              label={`Daily budget (${s.selection.currency})`}
              hint="Amount in your Ads account currency."
            >
              <input
                inputMode="decimal"
                value={d.budget}
                onChange={(e) => patch({ budget: e.target.value })}
              />
            </Field>
            <Field label="Country code">
              <input
                maxLength={2}
                value={d.country_code}
                onChange={(e) =>
                  patch({ country_code: e.target.value.toUpperCase() })
                }
              />
            </Field>
            <Field label="Language code">
              <input
                value={d.language}
                onChange={(e) => patch({ language: e.target.value })}
              />
            </Field>
          </div>
          <div className="info">
            <Icon name="shield" />
            Safety brake on · Initial end date: account today + {
              s.brake_days
            }{" "}
            days ({s.selection.time_zone}).
          </div>
        </div>
      )}
      {step === 1 && (
        <>
          <div className="panel">
            <div className="panel-heading">
              <h2>Keywords</h2>
              <small>{d.keywords.length} keywords</small>
            </div>
            {d.keywords.map((k, i) => (
              <div className="keyword-row" key={i}>
                <Field label={`Keyword ${i + 1}`}>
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
                <Field label={`Match ${i + 1}`}>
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
                    <option>EXACT</option>
                    <option>PHRASE</option>
                  </select>
                </Field>
                {d.keywords.length > 1 && (
                  <button
                    className="icon-button"
                    aria-label={`Remove keyword ${i + 1}`}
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
              Add keyword
            </button>
          </div>
          <div className="panel">
            <h2>One responsive search ad</h2>
            <Field label="Final URL">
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
          <h2>Review your paused campaign</h2>
          <dl>
            <dt>Account</dt>
            <dd>
              {s.selection.name} · {s.selection.customer_id}
            </dd>
            <dt>Project</dt>
            <dd>
              {s.projects.find((p) => p.id === Number(d.project_id))?.name}
            </dd>
            <dt>Daily budget</dt>
            <dd>
              {d.budget} {s.selection.currency}
            </dd>
            <dt>Targeting</dt>
            <dd>
              {d.country_code} · {d.language}
            </dd>
            <dt>Keywords</dt>
            <dd>
              {d.keywords.map((k) => `${k.text} (${k.match})`).join(", ")}
            </dd>
            <dt>Final URL</dt>
            <dd>{d.final_url}</dd>
            <dt>Headlines</dt>
            <dd>{d.headlines.join(" | ")}</dd>
            <dt>Descriptions</dt>
            <dd>{d.descriptions.join(" · ")}</dd>
            <dt>Status</dt>
            <dd>PAUSED</dd>
            <dt>Safety brake</dt>
            <dd>On · {s.brake_days} days</dd>
          </dl>
          <div className="info">
            No advertising spend starts when you create this campaign. If a
            request is interrupted, sync and check your account before retrying
            to avoid creating a duplicate.
          </div>
        </div>
      )}
      <div className="actions wizard-actions">
        <button
          className="secondary"
          disabled={busy}
          onClick={() => (step === 0 ? go("Campaigns") : setStep(step - 1))}
        >
          {step === 0 ? "Cancel" : "Back"}
        </button>
        {step < 2 ? (
          <button onClick={next}>
            Continue
            <Icon name="arrow" />
          </button>
        ) : (
          <button disabled={busy || !s.google_connected} onClick={create}>
            {busy ? "Creating…" : "Create PAUSED campaign"}
          </button>
        )}
      </div>
    </div>
  );
}
