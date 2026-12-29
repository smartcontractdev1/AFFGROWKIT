import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ApiClient, ApiError, type Me, type Session } from "./api";
import { guardRoute, safeNext } from "./routes";

const api = new ApiClient(
  import.meta.env.VITE_API_BASE ||
    (import.meta.env.DEV
      ? "http://127.0.0.1:8787"
      : "https://api.affgrowkit.com"),
);
const mock = api.base === "mock";
const query = new URLSearchParams(location.search);
const next = safeNext(query.get("next"));
function navigate(path: string) {
  location.assign(safeNext(path));
}
function googleSignIn(path: string) {
  location.assign(
    `${api.base}/v1/auth/google/start?next=${encodeURIComponent(safeNext(path))}`,
  );
}
function errorMessage(e: unknown) {
  return e instanceof ApiError
    ? e.message
    : "Something went wrong. Please try again.";
}
function date(raw: string | null) {
  return raw
    ? new Date(raw).toLocaleDateString("en", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "No expiry";
}
function Brand() {
  return (
    <a className="brand" href="/" aria-label="AffGrowKit home">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <g fill="currentColor">
          <rect x="2" y="19" width="7" height="11" rx="2" />
          <rect x="12" y="11" width="7" height="19" rx="2" />
          <rect x="22" y="2" width="8" height="28" rx="2" />
        </g>
      </svg>
      <span>
        Aff<span className="brand-green">Grow</span>Kit
      </span>
    </a>
  );
}
function Arrow() {
  return <span aria-hidden="true">↗</span>;
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="notice" role="alert">
      {children}
    </p>
  );
}
function Upgrade({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal"
      onCancel={close}
      aria-labelledby="upgrade-title"
    >
      <span className="badge">PRIVATE BETA</span>
      <h2 id="upgrade-title">A little more room to grow.</h2>
      <p>Pro brings Google Ads tools to your desktop workspace.</p>
      <p>
        During beta, contact{" "}
        <a href="mailto:support@affgrowkit.com">support@affgrowkit.com</a>.
      </p>
      <div className="actions">
        <a className="button" href="mailto:support@affgrowkit.com">
          Contact support <Arrow />
        </a>
        <button className="secondary" onClick={close} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
function Auth({ register }: { register: boolean }) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const incomingError =
    query.get("error") === "email_exists"
      ? "This email already has a password account — sign in with your password"
      : query.get("error") === "google_failed"
        ? "Google sign-in could not be completed. Please try again."
        : "";
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/v1/auth/web/${register ? "register" : "login"}`, {
        email,
        password,
      });
      setPassword("");
      navigate(next);
    } catch (e) {
      setError(errorMessage(e));
      setPassword("");
      setBusy(false);
    }
  }
  async function google() {
    if (!mock) return googleSignIn(next);
    await api.post("/v1/auth/web/login", { google: "true" });
    navigate(next);
  }
  return (
    <div className="auth-grid">
      <aside className="story">
        <span className="eyebrow">YOUR AFFILIATE WORKSPACE</span>
        <h1>
          A clearer view.
          <br />A calmer workflow.
        </h1>
        <p>
          One account for your workspace.
          <br />
          Your business data stays on your PC.
        </p>
        <div className="story-art" aria-hidden="true">
          <div className="art-top">
            <span />
            <span />
            <span />
          </div>
          <div className="art-content">
            <span className="art-label">A WORKSPACE OF YOUR OWN</span>
            <div className="art-chart">
              {[34, 47, 39, 61, 54, 74, 87].map((n, i) => (
                <i key={i} />
              ))}
            </div>
            <div className="art-bottom">
              <span>Projects</span>
              <span>Campaigns</span>
              <span>Commissions</span>
            </div>
          </div>
        </div>
        <small>Made for solo affiliate marketers · Windows desktop</small>
      </aside>
      <section className="auth-card">
        <span className="eyebrow">
          {register ? "START WITH A FREE ACCOUNT" : "WELCOME TO AFFGROWKIT"}
        </span>
        <h2>{register ? "Your next chapter." : "Welcome back."}</h2>
        <p>
          {register
            ? "Create your account. Make room for better work."
            : "Sign in to manage your account and desktop access."}
        </p>
        {(error || incomingError) && <Notice>{error || incomingError}</Notice>}
        {!register && (
          <>
            <button
              className="google-button secondary full"
              onClick={google}
              disabled={busy}
            >
              <span className="google-mark" aria-hidden="true">
                G
              </span>{" "}
              Continue with Google
            </button>
            <div className="divider">
              <span>or use your email</span>
            </div>
          </>
        )}
        <form onSubmit={submit}>
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              required
              minLength={register ? 10 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {register && <small>At least 10 characters.</small>}
          </label>
          {register && (
            <label className="checkbox">
              <input type="checkbox" required />
              <span>
                I agree to the{" "}
                <a
                  href="https://affgrowkit.com/terms"
                  target="_blank"
                  rel="noreferrer"
                >
                  Terms
                </a>{" "}
                and{" "}
                <a
                  href="https://affgrowkit.com/privacy"
                  target="_blank"
                  rel="noreferrer"
                >
                  Privacy Policy
                </a>
                .
              </span>
            </label>
          )}
          <button className="full" disabled={busy}>
            {busy
              ? "Please wait…"
              : register
                ? "Create account"
                : "Sign in with email"}{" "}
            <Arrow />
          </button>
        </form>
        <p className="switch">
          {register ? "Already have an account?" : "New to AffGrowKit?"}{" "}
          <a
            href={`${register ? "/signin" : "/register"}?next=${encodeURIComponent(next)}`}
          >
            {register ? "Sign in" : "Create an account"}
          </a>
        </p>
        <p className="help">
          Google sign-in identifies your account. Connecting Google Ads is a
          separate step in the desktop app.
        </p>
      </section>
    </div>
  );
}
function PlanCard({ me, upgrade }: { me: Me; upgrade: () => void }) {
  return (
    <section className="plan-card">
      <div>
        <span className="eyebrow">YOUR CURRENT PLAN</span>
        <h2>
          {me.plan.code === "pro" ? "Pro" : "Free"}{" "}
          <span className="badge">
            {me.plan.code === "pro"
              ? "ADS TOOLS INCLUDED"
              : "YOUR WORKSPACE STARTS HERE"}
          </span>
        </h2>
        <p>
          {me.plan.expires_at
            ? `Available until ${date(me.plan.expires_at)}`
            : "No expiry"}{" "}
          · One account. Your own workspace.
        </p>
      </div>
      {me.plan.code !== "pro" && (
        <button onClick={upgrade}>
          Upgrade to Pro <Arrow />
        </button>
      )}
    </section>
  );
}
function Home({ me, upgrade }: { me: Me; upgrade: () => void }) {
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">YOUR AFFGROWKIT ACCOUNT</span>
        <h1>
          Good to have you here
          {me.user.name ? `, ${me.user.name.split(" ")[0]}` : ""}.
        </h1>
        <p>A home for your account. A clear path to your desktop workspace.</p>
      </div>
      <PlanCard me={me} upgrade={upgrade} />
      <div className="home-grid">
        <section className="panel desktop-card">
          <span className="tile" aria-hidden="true">
            ▦
          </span>
          <span className="eyebrow">YOUR PRIVATE WORKSPACE</span>
          <h2>
            Better work starts
            <br />
            on your desktop.
          </h2>
          <p>
            Keep projects, commissions and your view of profit together. Your
            business data lives locally on your Windows PC.
          </p>
          <a className="button" href="https://affgrowkit.com/download/AffGrowKit_0.1.1_x64-setup.exe">
            Download for Windows <span aria-hidden="true">↓</span>
          </a>
          <small>Windows 10 / 11 · Private beta</small>
        </section>
        <section className="panel">
          <span className="eyebrow">GROW WITH PRO</span>
          <h2>Google Ads, in your workflow.</h2>
          <p>Unlock these tools in the AffGrowKit desktop app:</p>
          <ul className="feature-list">
            <li>
              <span>01</span>Connect Google Ads and sync campaign performance
            </li>
            <li>
              <span>02</span>Explore keyword volume and bid ranges
            </li>
            <li>
              <span>03</span>Create Search campaigns, always paused
            </li>
            <li>
              <span>04</span>Manage status, budgets and safety end dates
            </li>
          </ul>
          <p className="help">
            Local projects, commissions and export stay available on Free.
          </p>
        </section>
      </div>
      <section className="catalog">
        <div>
          <span className="badge">ON THE HORIZON</span>
          <h2>Project catalog — coming soon</h2>
          <p>A place to discover your next affiliate project.</p>
        </div>
        <span className="catalog-icon" aria-hidden="true">
          ▤
        </span>
      </section>
    </>
  );
}
function Account({ me, upgrade }: { me: Me; upgrade: () => void }) {
  const [sessions, setSessions] = useState<Session[] | null>(null),
    [error, setError] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(false);
  const passwordAccount = me.user.auth_methods.includes("password");
  useEffect(() => {
    api
      .get<{ sessions: Session[] }>("/v1/me/sessions")
      .then((r) => setSessions(r.sessions))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  async function revoke(session: Session) {
    setBusy(true);
    setError("");
    try {
      await api.delete(`/v1/me/sessions/${encodeURIComponent(session.id)}`);
      if (session.current) navigate("/signin");
      else setSessions(sessions!.filter((s) => s.id !== session.id));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function deleteAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.delete(
        "/v1/me",
        passwordAccount
          ? { password: confirmation }
          : { confirm_email: confirmation },
      );
      navigate("/signin");
    } catch (e) {
      if (e instanceof ApiError && e.code === "reauth_required")
        googleSignIn("/account");
      else setError(errorMessage(e));
      setConfirmation("");
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">YOU'RE IN CONTROL</span>
        <h1>Your account.</h1>
        <p>Manage your identity, plan and signed-in devices.</p>
      </div>
      {error && <Notice>{error}</Notice>}
      <PlanCard me={me} upgrade={upgrade} />
      <div className="account-grid">
        <section className="panel">
          <h2>Profile</h2>
          <dl>
            <dt>Email</dt>
            <dd>{me.user.email}</dd>
            <dt>Name</dt>
            <dd>{me.user.name || "-"}</dd>
            <dt>Sign-in methods</dt>
            <dd>
              {me.user.auth_methods
                .map((m) => (m === "google" ? "Google" : "Email & password"))
                .join(", ")}
            </dd>
            <dt>Member since</dt>
            <dd>{date(me.user.created_at)}</dd>
          </dl>
        </section>
        <section className="panel quota">
          <span className="eyebrow">TODAY'S QUOTA</span>
          <h2>
            {me.quota.used_today?.toLocaleString() ?? "-"}{" "}
            <span>/ {me.quota.limit_today?.toLocaleString() ?? "-"}</span>
          </h2>
          <p>Google Ads operations used today.</p>
          {me.quota.used_today != null && me.quota.limit_today != null && (
            <progress
              max={Math.max(1, me.quota.limit_today)}
              value={me.quota.used_today}
              aria-label="Google Ads operations used today"
            />
          )}
          <p className="help">
            Google Ads tools require Pro. Your local workspace is always yours.
          </p>
        </section>
      </div>
      <section className="panel sessions">
        <div className="section-heading">
          <div>
            <h2>Signed-in sessions</h2>
            <p>Sign out a browser or computer you no longer use.</p>
          </div>
        </div>
        {sessions === null ? (
          <p role="status">Loading sessions…</p>
        ) : sessions.length === 0 ? (
          <p>No active sessions.</p>
        ) : (
          <ul>
            {sessions.map((s) => (
              <li key={s.id}>
                <span className="session-icon" aria-hidden="true">
                  {s.kind === "web" ? "◎" : "▦"}
                </span>
                <div>
                  <strong>
                    {s.kind === "web" ? "Web browser" : "Windows desktop"}{" "}
                    {s.current && <span className="badge">THIS SESSION</span>}
                  </strong>
                  <p>Created {date(s.created_at)}</p>
                </div>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => revoke(s)}
                >
                  Sign out
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api.post("/v1/auth/logout");
              navigate("/signin");
            } catch (e) {
              setError(errorMessage(e));
              setBusy(false);
            }
          }}
        >
          Sign out of this account
        </button>
      </section>
      <section className="panel danger-panel">
        <h2>Delete account</h2>
        <p>
          Permanently delete your account, sessions and gateway records. Export
          your local workspace in the desktop app first. Local data on your PC
          is managed separately in desktop Settings.
        </p>
        {!deleting ? (
          <button
            className="danger secondary"
            onClick={() => setDeleting(true)}
          >
            Delete account
          </button>
        ) : (
          <form onSubmit={deleteAccount}>
            <p className="danger">
              This cannot be undone. Existing Google Ads campaigns keep their
              status, budgets and end dates.
            </p>
            <label>
              {passwordAccount
                ? "Confirm your password"
                : `Type your email: ${me.user.email}`}
              <input
                type={passwordAccount ? "password" : "email"}
                autoComplete={passwordAccount ? "current-password" : "off"}
                required
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <div className="actions">
              <button
                className="danger"
                disabled={
                  busy ||
                  !confirmation ||
                  (!passwordAccount && confirmation !== me.user.email)
                }
              >
                Permanently delete account
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setDeleting(false);
                  setConfirmation("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
function Desktop() {
  const handle = query.get("handle");
  const [info, setInfo] = useState<{
      user_code: string;
      expires_in: number;
    } | null>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState("pending"),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!handle) {
      setStatus("expired");
      return;
    }
    api
      .get<{ user_code: string; expires_in: number }>(
        `/v1/auth/desktop/info?handle=${encodeURIComponent(handle)}`,
      )
      .then(setInfo)
      .catch((e) => {
        if (e instanceof ApiError && e.code === "not_found")
          setStatus("expired");
        else setError(errorMessage(e));
      });
  }, [handle]);
  useEffect(() => {
    if (!info || status !== "pending") return;
    const timer = setInterval(
      () =>
        setInfo(
          (v) => v && { ...v, expires_in: Math.max(0, v.expires_in - 1) },
        ),
      1000,
    );
    return () => clearInterval(timer);
  }, [Boolean(info), status]);
  const expired = status === "expired" || info?.expires_in === 0;
  async function decide(approve: boolean) {
    setBusy(true);
    setError("");
    try {
      await api.post(`/v1/auth/desktop/${approve ? "approve" : "deny"}`, {
        handle,
      });
      setStatus(approve ? "approved" : "denied");
    } catch (e) {
      if (e instanceof ApiError && e.code === "not_found") setStatus("expired");
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="handoff-wrap">
      <section className="panel handoff">
        <span className="tile" aria-hidden="true">
          ▦
        </span>
        <span className="eyebrow">DESKTOP SIGN-IN</span>
        <h1>
          {expired
            ? "This code has expired."
            : status === "approved"
              ? "Your workspace is ready."
              : status === "denied"
                ? "Sign-in was denied."
                : "Is this your app?"}
        </h1>
        {error && <Notice>{error}</Notice>}
        {expired ? (
          <p>Return to AffGrowKit on your PC and start a new sign-in.</p>
        ) : status !== "pending" ? (
          <p>
            {status === "approved"
              ? "You can return to the app."
              : "No desktop session was approved. You can return to the app and try again."}
          </p>
        ) : info ? (
          <>
            <p>Does this code match the one in your AffGrowKit app?</p>
            <div className="user-code">{info.user_code}</div>
            <p className="help">
              Only approve if you started this sign-in on your own PC and both
              codes match.
            </p>
            <div className="actions">
              <button disabled={busy} onClick={() => decide(true)}>
                Yes, approve <Arrow />
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => decide(false)}
              >
                Deny
              </button>
            </div>
            <small>Expires in {Math.ceil(info.expires_in / 60)} min</small>
          </>
        ) : (
          !error && <p role="status">Checking your sign-in request…</p>
        )}
        <a className="back-link" href="/">
          Back to account home
        </a>
      </section>
      <p className="help">
        Your account sign-in does not grant Google Ads access.
      </p>
    </div>
  );
}
export default function App() {
  const path = location.pathname;
  const publicPage = ["/signin", "/register"].includes(path);
  const [me, setMe] = useState<Me | null>(null),
    [loading, setLoading] = useState(!publicPage),
    [error, setError] = useState(""),
    [upgrade, setUpgrade] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (publicPage) return;
    let alive = true;
    setLoading(true);
    setError("");
    api
      .get<Me>("/v1/me")
      .then((m) => {
        if (alive) {
          setMe(m);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.code === "unauthorized")
          navigate(guardRoute(`${path}${location.search}`, false)!);
        else {
          setError(errorMessage(e));
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [publicPage, path, attempt]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {mock && (
        <div className="mock-banner">
          <strong>MOCK API</strong> · Example accounts and sessions. No gateway
          connected.
        </div>
      )}
      <header className="site-header">
        <div className="wrap">
          <Brand />
          <nav aria-label="Main navigation">
            {publicPage ? (
              <a href="https://affgrowkit.com">
                Explore AffGrowKit <Arrow />
              </a>
            ) : (
              <>
                <a aria-current={path === "/" ? "page" : undefined} href="/">
                  Home
                </a>
                <a
                  aria-current={path === "/account" ? "page" : undefined}
                  href="/account"
                >
                  Account
                </a>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main" className="wrap" tabIndex={-1}>
        {publicPage ? (
          <Auth register={path === "/register"} />
        ) : loading ? (
          <div className="loading" role="status">
            Opening your account…
          </div>
        ) : error ? (
          <section className="panel">
            <Notice>{error}</Notice>
            <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </section>
        ) : (
          me &&
          (path === "/" ? (
            <Home me={me} upgrade={() => setUpgrade(true)} />
          ) : path === "/account" ? (
            <Account me={me} upgrade={() => setUpgrade(true)} />
          ) : path === "/desktop" ? (
            <Desktop />
          ) : (
            <section className="panel">
              <h1>Page not found.</h1>
              <a href="/">Return home</a>
            </section>
          ))
        )}
      </main>
      <footer className="site-footer wrap">
        <div>
          <Brand />
          <p>
            AffGrowKit is operated by T.Q.N., an individual based in Vietnam.
          </p>
        </div>
        <nav aria-label="Legal and support">
          <a href="https://affgrowkit.com/privacy">Privacy</a>
          <a href="https://affgrowkit.com/terms">Terms</a>
          <a href="mailto:support@affgrowkit.com">support@affgrowkit.com</a>
        </nav>
      </footer>
      {upgrade && <Upgrade close={() => setUpgrade(false)} />}
    </>
  );
}
