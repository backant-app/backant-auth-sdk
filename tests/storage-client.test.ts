import { describe, it, expect, vi, afterEach } from "vitest";
import { createAuthSDK } from "../src/client.js";
import { createMemoryAuthStorage } from "../src/storage.js";

describe("auth-sdk built-in storage client", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("uploads directly to presigned R2 URL without leaking Bearer token to R2", async () => {
    const storage = createMemoryAuthStorage();
    storage.setAccessToken("app-session-token");
    storage.setOrganizationId("org-42");

    const calls: Array<{ url: string; method?: string; headers?: Record<string, string> }> = [];

    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({ url, method: init?.method, headers });

      if (url.endsWith("/storage/uploads/presign")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              uploadId: "upl-1",
              assetId: "asset-1",
              mode: "presigned",
              uploadUrl: "https://acct.r2.cloudflarestorage.com/bucket/key?X-Amz-Signature=sig",
              headers: { "Content-Type": "text/plain" },
            },
          }),
          { status: 201 }
        );
      }

      if (url.startsWith("https://acct.r2.cloudflarestorage.com/")) {
        return new Response("", { status: 200, headers: { ETag: '"etag-1"' } });
      }

      if (url.endsWith("/storage/uploads/upl-1/complete")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "asset-1",
              type: "file",
              mimeType: "text/plain",
              size: 5,
              checksum: "abc",
              visibility: "private",
              status: "active",
              createdAt: Date.now(),
              createdBy: "user-1",
              env: "prod",
              metadata: { filename: "hello.txt" },
              storageProvider: "r2",
              servePath: "/api/assets/asset-1",
            },
          }),
          { status: 201 }
        );
      }

      if (url.endsWith("/storage/assets/asset-1/signed-url")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              assetId: "asset-1",
              url: "https://acct.r2.cloudflarestorage.com/bucket/key?download=1",
              mode: "presigned",
              provider: "r2",
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
            },
          }),
          { status: 200 }
        );
      }

      return new Response(JSON.stringify({ success: false }), { status: 404 });
    }) as typeof fetch;

    const sdk = createAuthSDK({
      baseUrl: "https://api.backant.app",
      serverId: "srv-1",
      env: "prod",
      storage,
    });

    const blob = new Blob(["hello"], { type: "text/plain" });
    const uploaded = await sdk.storage.upload(blob, {
      filename: "hello.txt",
      visibility: "private",
    });

    expect(uploaded.success).toBe(true);
    expect(uploaded.data?.id).toBe("asset-1");

    // Presign & complete receive Bearer + org headers
    expect(calls[0].headers?.Authorization).toBe("Bearer app-session-token");
    expect(calls[0].headers?.["x-organization-id"]).toBe("org-42");

    // Direct R2 PUT must NOT carry Backant Bearer token
    expect(calls[1].url).toContain("r2.cloudflarestorage.com");
    expect(calls[1].headers?.Authorization).toBeUndefined();

    // Signed download URL helper works
    const signed = await sdk.storage.getSignedUrl("asset-1", { download: true });
    expect(signed.success).toBe(true);
    expect(signed.data?.mode).toBe("presigned");
  });

  it("computes SHA-256 automatically and short-circuits PUT + complete when presign returns mode=deduplicated", async () => {
    const storage = createMemoryAuthStorage();
    storage.setAccessToken("app-session-token");

    const calls: Array<{ url: string; method?: string; body?: any }> = [];

    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const parsedBody =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method: init?.method, body: parsedBody });

      if (url.endsWith("/storage/uploads/presign")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              uploadId: "dedup-asset-existing",
              assetId: "asset-existing",
              mode: "deduplicated",
              deduplicated: true,
              uploadUrl: "",
              headers: {},
              asset: {
                id: "asset-existing",
                type: "image",
                mimeType: "image/png",
                size: 11,
                checksum: parsedBody?.checksum || "",
                visibility: "private",
                status: "active",
                createdAt: Date.now() - 10_000,
                lastReferencedAt: Date.now(),
                createdBy: "user-1",
                env: "dev",
                metadata: { filename: "bone-angle-1.png" },
                storageProvider: "r2",
                servePath: "/api/assets/asset-existing",
              },
            },
          }),
          { status: 200 }
        );
      }

      throw new Error(`Unexpected network call during deduplicated upload: ${url}`);
    }) as typeof fetch;

    const sdk = createAuthSDK({
      baseUrl: "https://api.backant.app",
      serverId: "srv-1",
      env: "dev",
      storage,
    });

    let lastProgress = 0;
    const blob = new Blob(["bone-render"], { type: "image/png" });
    const res = await sdk.storage.upload(blob, {
      filename: "bone-angle-1.png",
      onProgress: (pct) => {
        lastProgress = pct;
      },
    });

    expect(res.success).toBe(true);
    expect(res.data?.id).toBe("asset-existing");
    expect(lastProgress).toBe(100);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.deduplicate).toBe(true);
    expect(calls[0]!.body.checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("respects deduplicate: false option by skipping client short-circuit", async () => {
    const storage = createMemoryAuthStorage();
    storage.setAccessToken("app-session-token");

    let presignBody: any = null;
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/storage/uploads/presign")) {
        presignBody = typeof init?.body === "string" ? JSON.parse(init.body) : {};
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              uploadId: "upl-fresh",
              assetId: "asset-fresh",
              mode: "presigned",
              uploadUrl: "https://acct.r2.cloudflarestorage.com/bucket/fresh",
              headers: { "Content-Type": "text/plain" },
            },
          }),
          { status: 201 }
        );
      }
      if (url.startsWith("https://acct.r2.cloudflarestorage.com/")) {
        return new Response("", { status: 200 });
      }
      if (url.endsWith("/storage/uploads/upl-fresh/complete")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "asset-fresh",
              type: "file",
              mimeType: "text/plain",
              size: 4,
              checksum: "etag-1",
              visibility: "private",
              status: "active",
              createdAt: Date.now(),
              createdBy: "user-1",
              env: "dev",
              metadata: {},
              storageProvider: "r2",
              servePath: "/api/assets/asset-fresh",
            },
          }),
          { status: 201 }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const sdk = createAuthSDK({
      baseUrl: "https://api.backant.app",
      serverId: "srv-1",
      env: "dev",
      storage,
    });

    const res = await sdk.storage.upload(new Blob(["test"]), {
      filename: "test.txt",
      deduplicate: false,
    });
    expect(res.success).toBe(true);
    expect(presignBody.deduplicate).toBe(false);
    expect(presignBody.checksum).toBeUndefined();
  });
});
