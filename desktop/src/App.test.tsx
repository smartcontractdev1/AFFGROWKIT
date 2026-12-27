import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
const run = vi.fn();
const workspace = vi.hoisted(() => ({
  error: { code: "offline", message: "Cached data is available." } as
    | { code: string; message: string }
    | null,
  dismiss: vi.fn(() => {
    workspace.error = null;
  }),
}));
vi.mock("./state", () => ({
  useWorkspace: () => ({
    s: {
      signed_in: true,
      user: { id: "1", email: "free@example.test" },
      plan: { code: "free", expires_at: null },
      entitlements: { ads: false },
      web_app_url: "https://app.affgrowkit.com",
      mock: false,
      scenario: "normal",
      gateway_url: "https://api.affgrowkit.com",
      google_connected: true,
      selection: {
        customer_id: "1001",
        name: "Cached account",
        currency: "USD",
        time_zone: "UTC",
        is_manager: false,
        parent_manager_id: null,
      },
      campaigns: [],
      projects: [],
      commissions: [],
      brake_days: 3,
      period_days: 30,
      last_sync: null,
      notice: null,
      quota: null,
    },
    run,
    error: workspace.error,
    busy: false,
    loading: false,
    dismiss: workspace.dismiss,
  }),
}));
afterEach(cleanup);
it("dismisses a stale error when navigating to another screen", () => {
  workspace.error = { code: "offline", message: "Cached data is available." };
  workspace.dismiss.mockClear();
  Element.prototype.scrollTo = vi.fn();
  render(<App />);
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Projects" }));
  expect(workspace.dismiss).toHaveBeenCalledWith(true);
  expect(screen.queryByRole("alert")).toBeNull();
});
it("locks Ads tools on Free while keeping local projects, commissions and export usable", () => {
  workspace.error = null;
  Element.prototype.scrollTo = vi.fn();
  render(<App />);
  expect(
    screen.getByRole("heading", { name: "Google Ads tools, with Pro." }),
  ).toBeInTheDocument();
  for (const name of ["Keyword lookup", "Create campaign", "Switch"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(
      screen.getByRole("heading", { name: "Google Ads tools, with Pro." }),
    ).toBeInTheDocument();
  }
  fireEvent.click(
    screen.getByRole("button", { name: "Projects" }),
  );
  expect(
    screen.queryByRole("heading", { name: "Google Ads tools, with Pro." }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Commissions" }),
  );
  expect(
    screen.getByRole("heading", { name: "Record what you earn." }),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Settings" }),
  );
  expect(
    screen.getByRole("heading", { name: "Free plan" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Export all data" }));
  expect(run).toHaveBeenCalledWith("export");
  fireEvent.click(
    screen.getByRole("button", { name: "Delete account on the web" }),
  );
  expect(run).toHaveBeenCalledWith("account_web");
  expect(screen.queryByLabelText(/password/i)).toBeNull();
});
