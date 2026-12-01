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
```

## OAuth & MFA

- Start OAuth: redirect the browser to `auth.getOAuthStartUrl("google" | "github")`. On callback, read the one-time `code` from the URL fragment and exchange it via `await auth.exchangeOAuthCode(code)`.
- MFA enrollment / verification: `enrollMfa()`, `verifyMfaEnrollment(code)`, `completeMfaChallenge(challengeToken, code)`, and `disableMfa({ password | code | recoveryCode })`.
