import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Auth, AdsLocked } from "./screens-account";
import type { Run, Snapshot } from "./types";
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const s = {
  gateway_url: "https://api.affgrowkit.com",
  mock: true,
  user: null,
} as Snapshot;
describe("browser sign-in", () => {
  it("shows a matching code and polls at the gateway interval, without password inputs", async () => {
    vi.useFakeTimers();
    const run = vi
      .fn()
      .mockImplementation(async (action) =>
        action === "desktop_begin"
          ? { user_code: "ABCD-2345", expires_in: 600, interval: 3 }
          : { status: "pending" },
      );
    render(<Auth s={s} run={run as Run} busy={false} />);
    expect(screen.queryByLabelText("Password")).toBeNull();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Sign in with your browser/i }),
      );
    });
    expect(screen.getByText("ABCD-2345")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(2999);
    });
    expect(run).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(run).toHaveBeenLastCalledWith("desktop_poll", {}, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    expect(run).toHaveBeenLastCalledWith("desktop_cancel");
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    expect(run).toHaveBeenCalledTimes(3);
  });
  it("shows expired requests with a retry action", async () => {
    vi.useFakeTimers();
    const run = vi
      .fn()
      .mockResolvedValueOnce({
        user_code: "ABCD-2345",
        expires_in: 600,
        interval: 2,
      })
      .mockResolvedValue({ status: "expired" });
    render(<Auth s={s} run={run as Run} busy={false} />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Sign in with your browser/i }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText(/sign-in expired/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Try again/i }),
    ).toBeInTheDocument();
  });
});
it("opens the web account from a Free locked state", async () => {
  const run = vi.fn();
  render(<AdsLocked run={run as Run} />);
  fireEvent.click(
    screen.getByRole("button", { name: /Upgrade on app.affgrowkit.com/ }),
  );
  expect(run).toHaveBeenCalledWith("account_web");
  expect(
    screen.getByText(/Projects, commissions and export/),
  ).toBeInTheDocument();
});
