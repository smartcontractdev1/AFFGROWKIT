import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useWorkspace } from "./state";
import type { Snapshot } from "./types";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
describe("cached workspace notices", () => {
  it("clears an error after a later successful action", async () => {
    const signedOut = {
      signed_in: false,
      google_connected: false,
      entitlements: { ads: false },
    } as Snapshot;
    vi.mocked(invoke)
      .mockReset()
      .mockResolvedValueOnce(signedOut)
      .mockRejectedValueOnce({ code: "offline", message: "Unavailable" })
      .mockResolvedValueOnce(signedOut)
      .mockResolvedValueOnce(signedOut);
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.run("sync");
    });
    expect(result.current.error?.code).toBe("offline");
    await act(async () => {
      await result.current.run("snapshot");
    });
    expect(result.current.error).toBeNull();
  });
  it("keeps an active quota countdown when dismissed on the same screen", async () => {
    const signedOut = {
      signed_in: false,
      google_connected: false,
      entitlements: { ads: false },
    } as Snapshot;
    vi.mocked(invoke)
      .mockReset()
      .mockResolvedValueOnce(signedOut)
      .mockRejectedValueOnce({
        code: "quota_exceeded",
        message: "Wait before retrying.",
        retry_after: 30,
      })
      .mockResolvedValueOnce(signedOut);
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.run("sync");
    });
    expect(result.current.error?.code).toBe("quota_exceeded");
    act(() => result.current.dismiss());
    expect(result.current.error?.code).toBe("quota_exceeded");
  });
  it("ignores a claim response that arrives after browser sign-in is cancelled", async () => {
    const signedOut = {
      signed_in: false,
      google_connected: false,
      entitlements: { ads: false },
    } as Snapshot;
    let resolveClaim!: (state: Snapshot) => void;
    const claim = new Promise<Snapshot>((resolve) => {
      resolveClaim = resolve;
    });
    vi.mocked(invoke)
      .mockReset()
      .mockResolvedValueOnce(signedOut)
      .mockImplementation((_command, args) => {
        const action = (args as { action: string }).action;
        return action === "desktop_poll" ? claim : Promise.resolve(signedOut);
      });
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    let pending!: Promise<Snapshot | undefined>;
    act(() => {
      pending = result.current.run("desktop_poll", {}, true);
    });
    await act(async () => {
      await result.current.run("desktop_cancel");
    });
    await act(async () => {
      resolveClaim({ ...signedOut, signed_in: true });
      await pending;
    });
    expect(result.current.s?.signed_in).toBe(false);
  });
  it("dismisses a notice returned by Rust bootstrap, without a gateway call", async () => {
    const state: Snapshot = {
      signed_in: true,
      user: { id: "1", email: "demo@example.test" },
      mock: false,
      scenario: "normal",
      gateway_url: "https://api.affgrowkit.com",
      google_connected: false,
      selection: null,
      campaigns: [],
      projects: [],
      commissions: [],
      brake_days: 3,
      period_days: 30,
      last_sync: null,
      notice: { code: "offline", message: "Cached data is available." },
      quota: null,
      plan: { code: "pro", expires_at: null },
      entitlements: { ads: true },
      web_app_url: "https://app.affgrowkit.com",
    };
    vi.mocked(invoke)
      .mockResolvedValueOnce(state)
      .mockResolvedValue({ ...state, notice: null });
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.s?.notice?.code).toBe("offline");
    act(() => result.current.dismiss());
    await waitFor(() => expect(result.current.s?.notice).toBeNull());
    expect(invoke).toHaveBeenLastCalledWith("execute", {
      action: "snapshot",
      payload: {},
    });
  });
});
