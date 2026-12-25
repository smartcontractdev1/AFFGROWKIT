import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useWorkspace } from "./state";
import type { Snapshot } from "./types";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
describe("cached workspace notices", () => {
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
