# @backant-app/auth-sdk

Lightweight TypeScript client for Backant application authentication, MFA, OAuth, and organization APIs.

## Install

```bash
npm install @backant-app/auth-sdk
```

## Quick Start

```ts
import { createAuthSDK } from "@backant-app/auth-sdk";

const auth = createAuthSDK({
  baseUrl: "https://api.backant.app",
  serverId: "my-server",
  env: "dev",
});

// Tokens returned by register, login, verifyEmail, consumeMagicLink,
// completeMfaChallenge, verifyMfaEnrollment, and exchangeOAuthCode
// are stored automatically.
await auth.login("person@example.test", "a-long-test-password");

const me = await auth.me();
const orgs = await auth.listOrganizations();
if (orgs.data?.[0]) {
  auth.setOrganizationId(orgs.data[0].organization.id);
}

// Pass directly into Live Query or custom route fetches
const headers = auth.getLiveQueryAuthHeaders();

await auth.logoutAll();
await auth.deleteAccount(); // permanently deletes the signed-in user (DELETE /me)
```

## OAuth & MFA

- Start OAuth: redirect the browser to `auth.getOAuthStartUrl("google" | "github")`. On callback, read the one-time `code` from the URL fragment and exchange it via `await auth.exchangeOAuthCode(code)`.
- MFA enrollment / verification: `enrollMfa()`, `verifyMfaEnrollment(code)`, `completeMfaChallenge(challengeToken, code)`, and `disableMfa({ password | code | recoveryCode })`.

## Built-in Storage (Cloudflare R2)

> **Authentication required:** `auth.storage.*` calls `/:serverId/:env/storage/*` and requires an active user session (`auth.login()` / OAuth / magic link). Unauthenticated requests return `401 Authentication required for storage operation`. For public or single-user apps without login, issue presigned PUT URLs from a Backant Action using `ctx.assets.getUploadUrl()` + `ctx.assets.completeUpload(uploadId)` instead.

Upload files directly to Backant's built-in R2 storage via short-lived presigned URLs (single-part uploads `<= 10 MB` compute SHA-256 via Web Crypto and deduplicate identical caller-owned files automatically by default; files `> 10 MB` use chunked multipart upload):

```ts
const { data: asset } = await auth.storage.upload(file, {
  visibility: "private",
  // deduplicate: false, // optional: force a separate new asset copy
  // ttlSeconds: 86400,  // optional: expire temporary unreferenced uploads
  onProgress: (pct) => console.log(`${pct}%`),
});

const { data: signed } = await auth.storage.getSignedUrl(asset.id, { download: true });
const { data: list } = await auth.storage.list({ limit: 50 });
await auth.storage.delete(asset.id);
```
