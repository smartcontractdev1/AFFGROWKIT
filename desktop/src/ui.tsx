import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AppError, Daily } from "./types";
import { integer, money } from "./format";
import { useT } from "./i18n";
export function Icon({
  name = "chart",
  size = 20,
}: {
  name?: string;
  size?: number;
}) {
  const paths: Record<string, ReactNode> = {
    chart: (
      <>
        <path d="M4 4v16h17M8 15l4-5 4 2 5-7" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    plus: <path d="M12 4v16M4 12h16" />,
    wallet: (
      <>
        <path d="M4 7V5h14v2M4 7h16v14H4zM20 12h-6v5h6" />
      </>
    ),
    settings: (
      <>
        <path d="M6 3v18M12 3v18M18 3v18M3 8h6m0 7h6m0-9h6" />
      </>
    ),
    shield: <path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6zM8 12l3 3 5-6" />,
    sync: (
      <>
        <path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5M4 16a8 8 0 0 0 14 3l3-3m0 5v-5h-5" />
      </>
    ),
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    back: <path d="M20 12H4m6-6-6 6 6 6" />,
    computer: (
      <>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M8 21h8m-4-4v4" />
      </>
    ),
    google: (
      <>
        <path d="M9 4H4v16h5M13 8l4 4-4 4m-6-4h10" />
      </>
    ),
    file: (
      <>
        <path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8m-8 4h8" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name] || paths.chart}
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <svg
        aria-hidden="true"
        width="29"
        height="29"
        viewBox="0 0 32 32"
        fill="currentColor"
      >
        <rect x="2" y="19" width="7" height="11" rx="2" />
        <rect x="12" y="11" width="7" height="19" rx="2" />
        <rect x="22" y="2" width="8" height="28" rx="2" />
      </svg>
      <span>AffGrowKit</span>
    </div>
  );
}
export function Badge({ status }: { status: string }) {
  const { t } = useT();
  return (
    <span
      className={`badge ${status === "ENABLED" ? "good" : status === "PAUSED" ? "paused" : ""}`}
    >
      <span className="dot" />
      {status === "ENABLED"
        ? t("status.enabled")
        : status === "PAUSED"
          ? t("status.paused")
          : status}
    </span>
  );
}
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name="grid" size={28} />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Skeleton() {
  const { t } = useT();
  return (
    <div className="skeleton" role="status" aria-label={t("common.loading")}>
      <div />
      <div />
      <div />
      <span className="sr-only">{t("common.loadingShort")}</span>
    </div>
  );
}
export function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: string;
}) {
  return (
    <div className="stat">
      <p>{label}</p>
      <strong className={tone}>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
export function ErrorBanner({
  error,
  onReconnect,
  onDismiss,
}: {
  error: AppError;
  onReconnect?: () => void;
  onDismiss?: () => void;
}) {
  const [remaining, setRemaining] = useState(error.retry_after || 0);
  useEffect(() => {
    setRemaining(error.retry_after || 0);
    const timer = setInterval(
      () => setRemaining((n) => Math.max(0, n - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [error]);
  const { t, errorText } = useT();
  const title =
    error.code === "offline"
      ? t("banners.offline")
      : error.code === "quota_exceeded"
        ? t("banners.quota")
        : t("banners.attention");
  return (
    <div className="error-banner" role="alert">
      <div>
        <strong>{title}</strong>
        <p>
          {errorText(error.code, error.message)}
          {remaining > 0 && ` ${t("common.retryIn", { n: remaining })}`}
        </p>
      </div>
      {error.code === "google_auth_revoked" && onReconnect && (
        <button className="secondary" onClick={onReconnect}>
          {t("connect.reconnect")}
        </button>
      )}
      {onDismiss && (
        <button
          className="icon-button"
          aria-label={t("common.dismiss")}
          onClick={onDismiss}
        >
          ×
        </button>
      )}
    </div>
  );
}
export function Confirm({
  title,
  children,
  onConfirm,
  onCancel,
  danger = false,
}: {
  title: string;
  children: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal?.();
  }, []);
  const { t } = useT();
  return (
    <dialog
      open={typeof HTMLDialogElement.prototype.showModal !== "function"}
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2 id={id}>{title}</h2>
      <div className="dialog-body">{children}</div>
      <div className="actions right">
        <button className="secondary" onClick={onCancel} autoFocus>
          {t("common.cancel")}
        </button>
        <button className={danger ? "danger" : ""} onClick={onConfirm}>
          {t("common.confirm")}
        </button>
      </div>
    </dialog>
  );
}
export function DailyChart({
  daily,
  currency,
}: {
  daily: Daily[];
  currency: string;
}) {
  const rows = [...daily].sort((a, b) => a.date.localeCompare(b.date));
  const line = (key: "cost_micros" | "clicks") => {
    const max = Math.max(1, ...rows.map((x) => x[key] ?? 0));
    let drawing = false;
    return rows
      .map((r, i) => {
        const n = r[key];
        if (n == null) {
          drawing = false;
          return "";
        }
        const point = `${24 + (i * 592) / Math.max(1, rows.length - 1)},${148 - (n / max) * 120}`;
        const part = `${drawing ? "L" : "M"}${point}`;
        drawing = true;
        return part;
      })
      .join(" ");
  };
  const { t, lang } = useT();
  if (!rows.length)
    return (
      <Empty title={t("chart.emptyTitle")}>{t("chart.emptyBody")}</Empty>
    );
  return (
    <div className="chart">
      <div className="chart-legend">
        <span>
          <i className="cost-key" />
          {t("chart.cost", { currency })}
        </span>
        <span>
          <i className="click-key" />
          {t("chart.clicks")}
        </span>
      </div>
      <svg
        viewBox="0 0 640 175"
        role="img"
        aria-label={t("chart.aria")}
      >
        <path className="chart-grid" d="M24 28H616M24 88H616M24 148H616" />
        <path className="cost-line" d={line("cost_micros")} />
        <path className="click-line" d={line("clicks")} />
      </svg>
      <div className="chart-dates">
        <span>{rows[0]?.date}</span>
        <span>{rows.at(-1)?.date}</span>
      </div>
      <details>
        <summary>{t("chart.view")}</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t("chart.date")}</th>
                <th>{t("chart.costCol")}</th>
                <th>{t("chart.clicksCol")}</th>
                <th>{t("chart.impressions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date}>
                  <th>{r.date}</th>
                  <td>{money(r.cost_micros, currency, lang)}</td>
                  <td>{integer(r.clicks, lang)}</td>
                  <td>{integer(r.impressions, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
