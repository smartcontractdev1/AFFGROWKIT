import { describe, it, expect, vi } from "vitest";
import { ApiClient, ApiError } from "./api";
import { safeNext, guardRoute } from "./routes";
describe("cookie API client", () => {
  it("default fetcher is not called with the client as `this` (browser Illegal invocation)", async () => {
    const original = globalThis.fetch;
    const strict = vi.fn(function (this: unknown) {
      if (this !== undefined && this !== globalThis)
        throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response("{}"));
    });
    globalThis.fetch = strict as unknown as typeof fetch;
    try {
      await new ApiClient("https://api.affgrowkit.com").get("/v1/me");
      expect(strict).toHaveBeenCalledOnce();
    } finally {
      globalThis.fetch = original;
    }
  });
  it("includes credentials on reads and mutations, without a bearer", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response("{}")));
    const api = new ApiClient("https://api.affgrowkit.com", fetcher);
    await api.get("/v1/me");
    await api.post("/v1/auth/web/login", {
      email: "a@example.test",
      password: "example-only",
    });
    for (const [, options] of fetcher.mock.calls) {
      expect(options.credentials).toBe("include");
      expect(options.headers).not.toHaveProperty("Authorization");
      expect(options.headers["Content-Type"]).toBe("application/json");
    }
    expect(fetcher.mock.calls[1][1].body).toContain("example-only");
  });
  it("sends the JSON content type and cookies even on bodyless logout and session revocation", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response("{}")));
    const api = new ApiClient("https://api.affgrowkit.com", fetcher);
    await api.post("/v1/auth/logout");
    await api.delete("/v1/me/sessions/7");
    for (const [, options] of fetcher.mock.calls) {
      expect(options.credentials).toBe("include");
      expect(options.headers["Content-Type"]).toBe("application/json");
    }
  });
  it("preserves error codes for reauthentication and rejects invalid JSON safely", async () => {
    const api = new ApiClient(
      "https://api.affgrowkit.com",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            '{"error":{"code":"reauth_required","message":"secret"}}',
            { status: 401 },
          ),
        ),
    );
    await expect(
      api.delete("/v1/me", { confirm_email: "a@example.test" }),
    ).rejects.toMatchObject({ code: "reauth_required" });
    const broken = new ApiClient(
      "https://api.affgrowkit.com",
      vi.fn().mockResolvedValue(new Response("broken")),
    );
    await expect(broken.get("/v1/me")).rejects.toBeInstanceOf(ApiError);
  });
});
describe("route guards", () => {
  it("retains the complete desktop return path when signed out", () => {
    expect(guardRoute("/desktop?handle=abc", false)).toBe(
      "/signin?next=%2Fdesktop%3Fhandle%3Dabc",
    );
    expect(guardRoute("/account", true)).toBeNull();
    expect(guardRoute("/register", false)).toBeNull();
  });
  it("prevents external and backslash return paths", () => {
    for (const path of [
      "//evil.test",
      "/\\evil.test",
      "https://evil.test",
      "javascript:alert(1)",
      "/%5cevil.test",
      "/\t/evil.test",
    ])
      expect(safeNext(path)).toBe("/");
    expect(safeNext("/desktop?handle=abc")).toBe("/desktop?handle=abc");
  });
});
