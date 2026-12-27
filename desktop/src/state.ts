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
  const quotaDeadline = useRef(0);
  const errorRef = useRef<AppError | null>(null);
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
      const quotaActive =
        errorRef.current?.code === "quota_exceeded" &&
        quotaDeadline.current > Date.now();
      if (!quotaActive) {
        errorRef.current = null;
        setError(null);
      }
      try {
        const out = await invoke<T>("execute", { action, payload });
        if (action === "desktop_poll" && generation !== authGeneration.current)
          return undefined;
        if (out && typeof out === "object" && "signed_in" in out)
          setS(out as unknown as Snapshot);
        errorRef.current = null;
        setError(null);
        quotaDeadline.current = 0;
        return out;
      } catch (e) {
        if (action === "desktop_poll" && generation !== authGeneration.current)
          return undefined;
        const normalized = normalize(e);
        if (normalized.code === "cancelled") return undefined;
        if (normalized.code === "quota_exceeded")
          quotaDeadline.current =
            Date.now() + Math.max(0, normalized.retry_after || 0) * 1000;
        errorRef.current = normalized;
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
        if (state.notice?.code === "quota_exceeded")
          quotaDeadline.current =
            Date.now() + Math.max(0, state.notice.retry_after || 0) * 1000;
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
          const normalized = normalize(e);
          errorRef.current = normalized;
          setError(normalized);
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
    dismiss: (force = false) => {
      if (
        !force &&
        (error || s?.notice)?.code === "quota_exceeded" &&
        quotaDeadline.current > Date.now()
      )
        return;
      errorRef.current = null;
      setError(null);
      quotaDeadline.current = 0;
      void run("snapshot", {}, true);
    },
  };
}
