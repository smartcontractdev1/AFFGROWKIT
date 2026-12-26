import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AppError, Snapshot, Run } from "./types";
function normalize(e: unknown): AppError {
  return typeof e === "object" && e !== null && "code" in e
    ? (e as AppError)
    : {
        code: "local_error",
        message: "The app could not complete this action. Please try again.",
      };
}
export function useWorkspace() {
  const authGeneration = useRef(0);
  const [s, setS] = useState<Snapshot | null>(null),
    [error, setError] = useState<AppError | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const run: Run = useCallback(
    async <T>(
      action: string,
      payload: Record<string, unknown> = {},
      quiet = false,
    ): Promise<T | undefined> => {
      if (
        [
          "desktop_begin",
          "desktop_cancel",
          "gateway",
          "logout",
          "remove_local_data",
        ].includes(action)
      )
        authGeneration.current++;
      const generation = authGeneration.current;
      if (!quiet) setBusy(true);
      setError(null);
      try {
        const out = await invoke<T>("execute", { action, payload });
        if (action === "desktop_poll" && generation !== authGeneration.current)
          return undefined;
        if (out && typeof out === "object" && "signed_in" in out)
          setS(out as unknown as Snapshot);
        return out;
      } catch (e) {
        if (action === "desktop_poll" && generation !== authGeneration.current)
          return undefined;
        const normalized = normalize(e);
        if (normalized.code === "cancelled") return undefined;
        setError(normalized);
        try {
          setS(
            await invoke<Snapshot>("execute", {
              action: "snapshot",
              payload: {},
            }),
          );
        } catch {
          /* Keep the last successfully loaded workspace. */
        }
        return undefined;
      } finally {
        if (!quiet) setBusy(false);
      }
    },
    [],
  );
  useEffect(() => {
    let alive = true;
    invoke<Snapshot>("bootstrap")
      .then(async (state) => {
        if (!alive) return;
        setS(state);
        setLoading(false);
        if (
          state.signed_in &&
          state.entitlements.ads &&
          state.google_connected &&
          state.selection
        ) {
          await run("sync", { days: state.period_days });
        }
      })
      .catch((e) => {
        if (alive) {
          setError(normalize(e));
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [run]);
  return {
    s,
    error,
    busy,
    loading,
    run,
    dismiss: () => {
      setError(null);
      void run("snapshot", {}, true);
    },
  };
}
