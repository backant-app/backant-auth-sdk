import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthSDK } from "../src/client.js";
import { createMemoryAuthStorage } from "../src/storage.js";

const BASE = "http://localhost:3000";
const SERVER = "srv-1";
const AUTH_PREFIX = `${BASE}/${SERVER}/dev/auth`;

describe("auth sdk session flow", () => {
  const fetchMock = vi.fn<typeof fetch>();
  let authHeader: string | undefined;

  beforeEach(() => {
    authHeader = undefined;
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      authHeader = headers.get("Authorization") ?? undefined;

      if (url === `${AUTH_PREFIX}/register` && method === "POST") {
        return json({ success: true, data: { user: { email: "a@b.com" } } });
      }
      if (url === `${AUTH_PREFIX}/login` && method === "POST") {
        return json({ success: true, data: { token: "session-token-abc" } });
      }
      if (url === `${AUTH_PREFIX}/me` && method === "GET") {
        if (!authHeader) {
          return json({ success: false, error: "Application authentication required" }, 401);
        }
        return json({ success: true, data: { id: "user-1", email: "a@b.com" } });
      }
      if (url === `${AUTH_PREFIX}/organizations` && method === "GET") {
        if (!authHeader?.startsWith("Bearer ")) {
          return json({ success: false, error: "Application authentication required" }, 401);
        }
        return json({
          success: true,
          data: [{ organization: { id: "org-1", name: "Acme", slug: "acme" }, roles: ["owner"] }],
        });
      }
      if (url === `${AUTH_PREFIX}/logout-all` && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url === `${AUTH_PREFIX}/me` && method === "DELETE") {
        if (!authHeader?.startsWith("Bearer ")) {
          return json({ success: false, error: "Application authentication required" }, 401);
        }
        return new Response(null, { status: 204 });
      }
      return json({ success: false, error: `Unexpected request: ${url}` }, 500);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("register → login → me → listOrganizations → logoutAll → me without bearer", async () => {
    const sdk = createAuthSDK({
      baseUrl: BASE,
      serverId: SERVER,
      env: "dev",
      storage: createMemoryAuthStorage(),
    });

    const registered = await sdk.register("a@b.com", "secret");
    expect(registered.success).toBe(true);

    const loggedIn = await sdk.login("a@b.com", "secret");
    expect(loggedIn.success).toBe(true);
    expect(sdk.getAccessToken()).toBe("session-token-abc");

    const me = await sdk.me();
    expect(me.success).toBe(true);
    expect(authHeader).toBe("Bearer session-token-abc");

    const orgs = await sdk.listOrganizations();
    expect(orgs.success).toBe(true);
    expect(orgs.data?.[0]?.organization.id).toBe("org-1");
    expect(orgs.data?.[0]?.roles).toEqual(["owner"]);
    expect(authHeader).toBe("Bearer session-token-abc");

    await sdk.logoutAll();
    expect(sdk.getAccessToken()).toBeNull();

    authHeader = "stale";
    const meAfterLogout = await sdk.me();
    expect(meAfterLogout.success).toBe(false);
    expect(authHeader).toBeUndefined();
  });

  it("deleteAccount sends DELETE /me and clears the stored access token", async () => {
    const sdk = createAuthSDK({
      baseUrl: BASE,
      serverId: SERVER,
      env: "dev",
      storage: createMemoryAuthStorage(),
    });
    await sdk.login("a@b.com", "secret");
    expect(sdk.getAccessToken()).toBe("session-token-abc");

    const deleted = await sdk.deleteAccount();
    expect(deleted.success).toBe(true);
    expect(sdk.getAccessToken()).toBeNull();
  });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}