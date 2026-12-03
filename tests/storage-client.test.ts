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
});
