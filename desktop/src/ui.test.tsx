import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Badge, ErrorBanner, Confirm, DailyChart } from "./ui";
describe("accessible safety components", () => {
  it("labels paused status explicitly", () => {
    render(<Badge status="PAUSED" />);
    expect(screen.getByText("Paused")).toBeVisible();
  });
  it("requires an explicit confirmation action", () => {
    const yes = vi.fn();
    render(
      <Confirm title="Enable campaign?" onConfirm={yes} onCancel={() => {}}>
        Daily budget: $10
      </Confirm>,
    );
    expect(yes).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(yes).toHaveBeenCalledOnce();
  });
  it("explains revocation and provides reconnect", () => {
    const reconnect = vi.fn();
    render(
      <ErrorBanner
        error={{ code: "google_auth_revoked", message: "Reconnect Google Ads" }}
        onReconnect={reconnect}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Reconnect Google Ads" }),
    );
    expect(reconnect).toHaveBeenCalledOnce();
  });
  it("keeps null chart values as dashes in the data table", () => {
    render(
      <DailyChart
        currency="USD"
        daily={[
          {
            date: "2026-12-25",
            cost_micros: null,
            clicks: null,
            impressions: 1,
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByText("View daily data"));
    expect(screen.getAllByText("-").length).toBeGreaterThanOrEqual(2);
  });
});
