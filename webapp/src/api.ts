export type Me = {
  user: {
    id: string;
    email: string;
    name: string | null;
    created_at: string;
    auth_methods: ("google" | "password")[];
  };
  plan: { code: "free" | "pro"; expires_at: string | null };
  entitlements: { ads: boolean };
  quota: { used_today: number | null; limit_today: number | null };
};
export type Session = {
  id: string;
  kind: "web" | "desktop";
  created_at: string;
  current: boolean;
};
const messages: Record<string, string> = {
  unauthorized:
    "Could not sign in. Check your credentials or continue with Google.",
  conflict: "This email already has an account. Please sign in.",
  reauth_required: "Please sign in with Google again to confirm this action.",
  not_found: "This request has expired or is no longer available.",
  invalid_request: "Please check your details and try again.",
  quota_exceeded: "Too many requests. Please wait and try again.",
  forbidden_locked: "This account is locked. Contact support@affgrowkit.com.",
  offline: "Cannot reach AffGrowKit. Check your connection and try again.",
};
export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 0,
  ) {
    super(
      messages[code] ||
        "AffGrowKit could not complete this request. Please try again.",
    );
  }
}
export class ApiClient {
  constructor(
    public base: string,
    // Bound to globalThis: browsers throw "Illegal invocation" when fetch is
    // called as a method of another object (this.fetcher(...)).
    private fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {}
  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (this.base === "mock") return mockRequest(method, path, body) as T;
    let response: Response;
    try {
      response = await this.fetcher(`${this.base.replace(/\/$/, "")}${path}`, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError("offline");
    }
    let data;
    try {
      data = await response.json();
    } catch {
      throw new ApiError("invalid_response", response.status);
    }
    if (!response.ok)
      throw new ApiError(data?.error?.code || "internal", response.status);
    return data as T;
  }
  get<T>(path: string) {
    return this.request<T>("GET", path);
  }
  post<T>(path: string, body?: unknown) {
    return this.request<T>("POST", path, body);
  }
  delete<T>(path: string, body?: unknown) {
    return this.request<T>("DELETE", path, body);
  }
}
// Example identities only. Live session cookies are exclusively handled by the browser/gateway.
const mockKey = "affgrowkit-mock-user";
let sessions: Session[] = [
  {
    id: "example-web",
    kind: "web",
    created_at: "2026-12-26T08:20:00Z",
    current: true,
  },
  {
    id: "example-desktop",
    kind: "desktop",
    created_at: "2026-12-25T10:00:00Z",
    current: false,
  },
];
function mockRequest(method: string, path: string, body: unknown): unknown {
  const fields = body as Record<string, string> | undefined;
  if (path.startsWith("/v1/auth/web/")) {
    sessionStorage.setItem(
      mockKey,
      JSON.stringify({
        email: fields?.email || "alex@example.test",
        google: fields?.google === "true",
      }),
    );
    return {};
  }
  const raw = sessionStorage.getItem(mockKey);
  if (!raw) throw new ApiError("unauthorized", 401);
  const user = JSON.parse(raw);
  if (
    path === "/v1/auth/logout" ||
    (path === "/v1/me" && method === "DELETE")
  ) {
    sessionStorage.removeItem(mockKey);
    return {};
  }
  if (path === "/v1/me")
    return {
      user: {
        id: "example-user",
        email: user.email,
        name: user.google ? "Alex Morgan" : null,
        created_at: "2026-12-26T08:20:00Z",
        auth_methods: [user.google ? "google" : "password"],
      },
      plan: { code: "free", expires_at: null },
      entitlements: { ads: false },
      quota: { used_today: 0, limit_today: 1500 },
    } satisfies Me;
  if (path === "/v1/me/sessions") return { sessions };
  if (path.startsWith("/v1/me/sessions/")) {
    const id = path.split("/").pop();
    const current = sessions.find((s) => s.id === id)?.current;
    sessions = sessions.filter((s) => s.id !== id);
    if (current) sessionStorage.removeItem(mockKey);
    return {};
  }
  if (path.startsWith("/v1/auth/desktop/info")) {
    const handle = new URL(path, "https://mock.test").searchParams.get(
      "handle",
    );
    if (!handle || handle === "expired") throw new ApiError("not_found", 404);
    return { user_code: "ABCD-2345", expires_in: 600 };
  }
  if (["/v1/auth/desktop/approve", "/v1/auth/desktop/deny"].includes(path))
    return {};
  throw new ApiError("not_found", 404);
}
