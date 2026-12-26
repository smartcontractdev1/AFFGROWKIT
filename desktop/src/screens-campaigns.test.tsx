import { render, screen, within, cleanup } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { Campaigns } from "./screens-campaigns";
import type { Campaign, Snapshot, Run } from "./types";
afterEach(cleanup);
function campaign(
  id: string,
  cost: number | null,
  commission: number | null,
): Campaign {
  return {
    campaign_id: id,
    name: `Campaign ${id}`,
    status: "PAUSED",
    channel: "SEARCH",
    daily_budget_micros: 10_000_000,
    end_date: null,
    cost_micros: cost,
    commission_micros: commission,
    profit_micros:
      cost === null || commission === null ? null : commission - cost,
    clicks: null,
    impressions: null,
    avg_cpc_micros: null,
    daily: [],
    project_id: null,
    brake_on: false,
  };
}
function dashboard(campaigns: Campaign[]) {
  const s: Snapshot = {
    signed_in: true,
    user: { id: "1", email: "demo@example.test" },
    mock: true,
    scenario: "normal",
    gateway_url: "https://api.affgrowkit.com",
    google_connected: true,
    selection: {
      customer_id: "1001",
      name: "Demo",
      currency: "USD",
      time_zone: "UTC",
      is_manager: false,
      parent_manager_id: null,
    },
    campaigns,
    projects: [],
    commissions: [],
    brake_days: 3,
    period_days: 30,
    last_sync: null,
    notice: null,
    quota: null,
    plan: { code: "pro", expires_at: null },
    entitlements: { ads: true },
    web_app_url: "https://app.affgrowkit.com",
  };
  render(
    <Campaigns
      s={s}
      run={vi.fn() as Run}
      busy={false}
      go={vi.fn()}
      onDetail={vi.fn()}
    />,
  );
  return (label: string) =>
    within(screen.getByText(label, { selector: "p" }).parentElement!);
}
describe("dashboard known-value totals", () => {
  it("sums partial cost, commission and profit with explicit coverage, preserving missing row cells", () => {
    const card = dashboard([
      campaign("1", 320_000_000, 960_000_000),
      campaign("2", 190_000_000, 220_000_000),
      campaign("3", null, null),
    ]);
    expect(card("Campaign cost").getByText("$510.00")).toBeVisible();
    expect(
      card("Campaign cost").getByText("2 of 3 campaigns with cost data"),
    ).toBeVisible();
    expect(card("Recorded commissions").getByText("$1,180.00")).toBeVisible();
    expect(
      card("Recorded commissions").getByText(
        "2 of 3 campaigns with commission data",
      ),
    ).toBeVisible();
    expect(card("Profit / loss").getByText("+$670.00")).toBeVisible();
    expect(
      card("Profit / loss").getByText(
        "2 of 3 campaigns have both cost and commission",
      ),
    ).toBeVisible();
    expect(
      within(
        screen.getByRole("rowheader", { name: /Campaign 3/ }).parentElement!,
      ).getAllByText("-").length,
    ).toBeGreaterThanOrEqual(3);
  });
  it("shows dashes only for totals with no known values", () => {
    const card = dashboard([campaign("1", null, null)]);
    for (const label of [
      "Campaign cost",
      "Recorded commissions",
      "Profit / loss",
    ])
      expect(card(label).getByText("-")).toBeVisible();
  });
  it("includes recorded zero and negative profit in totals and coverage", () => {
    const card = dashboard([
      campaign("1", 0, 0),
      campaign("2", 5_000_000, 0),
      campaign("3", null, null),
    ]);
    expect(card("Campaign cost").getByText("$5.00")).toBeVisible();
    expect(card("Recorded commissions").getByText("$0.00")).toBeVisible();
    expect(card("Profit / loss").getByText("-$5.00")).toBeVisible();
    expect(
      card("Profit / loss").getByText(
        "2 of 3 campaigns have both cost and commission",
      ),
    ).toBeVisible();
  });
});
