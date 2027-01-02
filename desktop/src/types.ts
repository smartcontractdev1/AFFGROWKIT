export type AppError = {
  code: string;
  message: string;
  retry_after?: number | null;
};
export type Account = {
  customer_id: string;
  name: string;
  currency: string;
  time_zone: string;
  is_manager: boolean;
  parent_manager_id: string | null;
};
export type Daily = {
  date: string;
  cost_micros: number | null;
  clicks: number | null;
  impressions: number | null;
};
export type Campaign = {
  campaign_id: string;
  name: string;
  status: string;
  channel: string;
  daily_budget_micros: number | null;
  end_date: string | null;
  cost_micros: number | null;
  clicks: number | null;
  impressions: number | null;
  avg_cpc_micros: number | null;
  daily: Daily[];
  project_id: number | null;
  brake_on: boolean;
  commission_micros: number | null;
  profit_micros: number | null;
};
export type Project = {
  id: number;
  name: string;
  program_url: string;
  network: string;
  commission_notes: string;
};
export type Commission = {
  id: number;
  campaign_id: string;
  date: string;
  amount_micros: number;
  note: string;
};
export type Snapshot = {
  signed_in: boolean;
  user: { id: string; email: string } | null;
  mock: boolean;
  scenario: string;
  gateway_url: string;
  google_connected: boolean;
  google_email?: string;
  selection: Account | null;
  campaigns: Campaign[];
  projects: Project[];
  commissions: Commission[];
  brake_days: number;
  period_days: number;
  period_start?: string;
  period_end?: string;
  last_sync: string | null;
  notice: AppError | null;
  quota: { used_today: number | null; limit_today: number | null } | null;
  plan: { code: "free" | "pro"; expires_at: string | null };
  entitlements: { ads: boolean };
  web_app_url: string;
  app_version?: string;
  telemetry_consent?: "yes" | "no" | null;
};
export type Run = <T = Snapshot>(
  action: string,
  payload?: Record<string, unknown>,
  quiet?: boolean,
) => Promise<T | undefined>;
export type ScreenProps = {
  s: Snapshot;
  run: Run;
  busy: boolean;
  go: (screen: string) => void;
};
