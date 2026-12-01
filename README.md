# @backant/auth-sdk

Lightweight TypeScript client for Backant application authentication and organization APIs.

```ts
import { createAuthSDK } from "@backant/auth-sdk";

const auth = createAuthSDK({
  baseUrl: "https://api.example.test",
  serverId: "my-server",
  env: "dev",
});

const login = await auth.login("person@example.test", "a-long-test-password");
if (login.data?.token) auth.setAccessToken(login.data.token);

const headers = auth.getLiveQueryAuthHeaders();
```