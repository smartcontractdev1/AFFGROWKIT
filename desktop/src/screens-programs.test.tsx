import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Projects } from "./screens-programs";
import type { Run } from "./types";

afterEach(cleanup);

it("shows a missing commission as a dash and only the next statuses", async () => {
  const run = vi.fn(async (action: string) => {
    if (action === "list_programs") {
      return {
        items: [
          {
            id: 3,
            project_name: "Shop",
            domain: "shop.example",
            platform: null,
            niche: null,
            status: "DRAFT",
            avg_commission_rate: null,
            commission_flat: null,
            avg_order_value: null,
            cookie_days: null,
            traffic_primary: null,
            cpc_primary: null,
            campaign_count: 0,
            profit_micros: null,
            locked: false,
            next_statuses: ["PASSED", "FAILED"],
          },
        ],
        total: 1,
        page: 1,
        page_size: 50,
        counts: { DRAFT: 1 },
        networks: [],
        always_editable: ["support_email"],
      };
    }
    if (action === "get_program") {
      return {
        id: 3,
        project_name: "Shop",
        domain: "shop.example",
        status: "DRAFT",
        campaign_count: 0,
        locked: false,
        next_statuses: ["PASSED", "FAILED"],
        always_editable: ["support_email"],
      };
    }
    return undefined;
  }) as unknown as Run;
  render(<Projects s={{} as never} run={run} busy={false} go={vi.fn()} />);
  expect(await screen.findByText("Shop")).toBeInTheDocument();
  expect(screen.getAllByText("-").length).toBeGreaterThan(0);
  fireEvent.click(screen.getByText("Shop"));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Overview" }));
  expect(within(dialog).getByRole("button", { name: "Passed screening" })).toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: "Running campaigns" })).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
  expect(within(dialog).getByLabelText("Domain")).toBeDisabled();
});
