import type { AuthTokenStorage } from "./storage.js";
import { createMemoryAuthStorage, createLocalStorageAuthStorage } from "./storage.js";

export type AuthEnvironment = "dev" | "staging" | "prod";

export interface AuthSDKConfig {
  baseUrl: string;
  serverId: string;
  env?: AuthEnvironment;
  storage?: AuthTokenStorage;
}

export interface AuthApiResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

type RequestOptions = RequestInit & { auth?: boolean };

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/$/, "");
}

export function createAuthSDK(input: AuthSDKConfig) {
  const baseUrl = trimBaseUrl(input.baseUrl);
  const serverId = input.serverId;
  const env = input.env || "dev";
  const storage = input.storage || createLocalStorageAuthStorage() || createMemoryAuthStorage();

  const authBase = () => `${baseUrl}/${encodeURIComponent(serverId)}/${encodeURIComponent(env)}/auth`;

  function getAccessToken(): string | null {
    return storage.getAccessToken();
  }

  function setAccessToken(token: string | null): void {
    storage.setAccessToken(token);
  }

  function getOrganizationId(): string | null {
    return storage.getOrganizationId();
  }

  function setOrganizationId(organizationId: string | null): void {
    storage.setOrganizationId(organizationId);
  }

  function authorizationHeaders(includeOrg = true): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (includeOrg) {
      const organizationId = getOrganizationId();
      if (organizationId) headers["x-organization-id"] = organizationId;
    }
    return headers;
  }

  function getLiveQueryAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const organizationId = getOrganizationId();
    if (organizationId) headers["x-organization-id"] = organizationId;
    return headers;
  }

  async function request<T>(path: string, options: RequestOptions = {}): Promise<AuthApiResult<T>> {
    const response = await fetch(`${authBase()}${path}`, {
      ...options,
      headers: {
        ...(options.auth === false ? { "Content-Type": "application/json" } : authorizationHeaders()),
        ...(options.headers || {}),
      },
    });
    if (response.status === 204) return { success: true };
    const payload = await response.json().catch(() => ({}));
    return payload as AuthApiResult<T>;
  }

  return {
    configure: (config: Partial<AuthSDKConfig>) => {
      if (config.storage) Object.assign(storage, config.storage);
    },
    getAccessToken,
    setAccessToken,
    getOrganizationId,
    setOrganizationId,
    authorizationHeaders,
    getLiveQueryAuthHeaders,
    getOAuthStartUrl: (provider: "google" | "github") => `${authBase()}/oauth/${provider}/start`,
    register: (email: string, password: string) =>
      request<{ token?: string; verificationRequired?: boolean; user?: unknown }>("/register", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email, password }),
      }),
    login: (email: string, password: string) =>
      request<{ token?: string; mfaRequired?: boolean; challengeToken?: string; user?: unknown }>("/login", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email, password }),
      }),
    logout: async () => {
      await request("/logout", { method: "POST" });
      setAccessToken(null);
      return { success: true };
    },
    me: () => request("/me", { method: "GET" }),
    verifyEmail: (token: string) =>
      request("/email/verify", { method: "POST", auth: false, body: JSON.stringify({ token }) }),
    requestPasswordReset: (email: string) =>
      request("/password-reset/request", { method: "POST", auth: false, body: JSON.stringify({ email }) }),
    confirmPasswordReset: (token: string, password: string) =>
      request("/password-reset/confirm", { method: "POST", auth: false, body: JSON.stringify({ token, password }) }),
    requestMagicLink: (email: string) =>
      request("/magic-link/request", { method: "POST", auth: false, body: JSON.stringify({ email }) }),
    consumeMagicLink: (token: string) =>
      request<{ token?: string; expiresAt?: string; user?: unknown }>("/magic-link/consume", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ token }),
      }),
    enrollMfa: () => request<{ secret: string; otpauthUrl: string; issuer: string }>("/mfa/enroll", { method: "POST" }),
    verifyMfaEnrollment: (code: string) =>
      request<{ recoveryCodes: string[] }>("/mfa/verify-enroll", { method: "POST", body: JSON.stringify({ code }) }),
    completeMfaChallenge: (challengeToken: string, code: string, recoveryCode?: string) =>
      request<{ token?: string; expiresAt?: string; user?: unknown }>("/mfa/challenge", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ challengeToken, code, recoveryCode }),
      }),
    regenerateMfaRecoveryCodes: () =>
      request<{ recoveryCodes: string[] }>("/mfa/recovery-codes/regenerate", { method: "POST" }),
    listOrganizations: () => request<{ id: string; name: string; slug: string }[]>("/organizations"),
    acceptInvite: (invitationId: string, token: string) =>
      request("/invitations/" + encodeURIComponent(invitationId) + "/accept", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
    rejectInvite: (invitationId: string, token: string) =>
      request("/invitations/" + encodeURIComponent(invitationId) + "/reject", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
  };
}

export type AuthSDK = ReturnType<typeof createAuthSDK>;

export function configureAuthSDK(config: AuthSDKConfig): AuthSDK {
  return createAuthSDK(config);
}