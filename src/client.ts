import type { AuthTokenStorage } from "./storage.js";
import { createMemoryAuthStorage, createLocalStorageAuthStorage } from "./storage.js";
import { createStorageClient } from "./storage-client.js";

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

export interface AuthOrganization {
  id: string;
  name: string;
  slug: string;
  status: string;
  ownerUserId: string;
  roles: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface AuthOrganizationMembership {
  organization: AuthOrganization;
  roles: string[];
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

  function persistTokenFromResult(result: AuthApiResult<{ token?: unknown }>): void {
    if (result.success && result.data && typeof result.data.token === "string") {
      setAccessToken(result.data.token);
    }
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
    storage: createStorageClient({
      baseUrl,
      serverId,
      env,
      getAuthHeaders: getLiveQueryAuthHeaders,
    }),
    getOAuthStartUrl: (provider: "google" | "github", options?: { redirectBaseUrl?: string }) => {
      const base = `${authBase()}/oauth/${provider}/start`;
      const explicit = options?.redirectBaseUrl?.trim();
      const browserOrigin =
        typeof window !== "undefined" &&
        window.location?.origin &&
        /^https?:\/\//i.test(window.location.origin)
          ? window.location.origin
          : "";
      const redirectBase = explicit || browserOrigin;
      if (!redirectBase) return base;
      return `${base}?redirectBaseUrl=${encodeURIComponent(redirectBase)}`;
    },
    register: async (email: string, password: string) => {
      const result = await request<{ token?: string; verificationRequired?: boolean; user?: unknown }>("/register", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email, password }),
      });
      persistTokenFromResult(result);
      return result;
    },
    login: async (email: string, password: string) => {
      const result = await request<{
        token?: string;
        mfaRequired?: boolean;
        mfaEnrollmentRequired?: boolean;
        mfaEnrollmentToken?: string;
        challengeToken?: string;
        user?: unknown;
      }>("/login", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email, password }),
      });
      persistTokenFromResult(result);
      return result;
    },
    logout: async () => {
      await request("/logout", { method: "POST" });
      setAccessToken(null);
      return { success: true };
    },
    logoutAll: async () => {
      await request("/logout-all", { method: "POST" });
      setAccessToken(null);
      return { success: true };
    },
    me: () => request("/me", { method: "GET" }),
    deleteAccount: async () => {
      await request("/me", { method: "DELETE" });
      setAccessToken(null);
      return { success: true };
    },
    verifyEmail: async (token: string) => {
      const result = await request<{ token?: string }>("/email/verify", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ token }),
      });
      persistTokenFromResult(result);
      return result;
    },
    requestPasswordReset: (email: string) =>
      request("/password-reset/request", { method: "POST", auth: false, body: JSON.stringify({ email }) }),
    confirmPasswordReset: (token: string, password: string) =>
      request("/password-reset/confirm", { method: "POST", auth: false, body: JSON.stringify({ token, password }) }),
    requestMagicLink: (email: string) =>
      request("/magic-link/request", { method: "POST", auth: false, body: JSON.stringify({ email }) }),
    consumeMagicLink: async (token: string) => {
      const result = await request<{ token?: string; expiresAt?: string; user?: unknown }>("/magic-link/consume", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ token }),
      });
      persistTokenFromResult(result);
      return result;
    },
    enrollMfa: (options?: { mfaEnrollmentToken?: string }) =>
      request<{ secret: string; otpauthUrl: string; issuer: string }>("/mfa/enroll", {
        method: "POST",
        auth: options?.mfaEnrollmentToken ? false : undefined,
        body: options?.mfaEnrollmentToken
          ? JSON.stringify({ mfaEnrollmentToken: options.mfaEnrollmentToken })
          : undefined,
      }),
    enrollMfaWithEnrollmentToken: (mfaEnrollmentToken: string) =>
      request<{ secret: string; otpauthUrl: string; issuer: string }>("/mfa/enroll", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ mfaEnrollmentToken }),
      }),
    verifyMfaEnrollment: async (code: string, options?: { mfaEnrollmentToken?: string }) => {
      const result = await request<{ recoveryCodes: string[]; token?: string }>("/mfa/verify-enroll", {
        method: "POST",
        auth: options?.mfaEnrollmentToken ? false : undefined,
        body: JSON.stringify(
          options?.mfaEnrollmentToken ? { code, mfaEnrollmentToken: options.mfaEnrollmentToken } : { code },
        ),
      });
      persistTokenFromResult(result);
      return result;
    },
    verifyMfaEnrollmentWithToken: async (code: string, mfaEnrollmentToken: string) => {
      const result = await request<{ recoveryCodes: string[]; token?: string }>("/mfa/verify-enroll", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ code, mfaEnrollmentToken }),
      });
      persistTokenFromResult(result);
      return result;
    },
    completeMfaChallenge: async (challengeToken: string, code: string, recoveryCode?: string) => {
      const result = await request<{ token?: string; expiresAt?: string; user?: unknown }>("/mfa/challenge", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ challengeToken, code, recoveryCode }),
      });
      persistTokenFromResult(result);
      return result;
    },
    disableMfa: (input: { password?: string; code?: string; recoveryCode?: string }) =>
      request("/mfa/disable", { method: "POST", body: JSON.stringify(input) }),
    regenerateMfaRecoveryCodes: () =>
      request<{ recoveryCodes: string[] }>("/mfa/recovery-codes/regenerate", { method: "POST" }),
    exchangeOAuthCode: async (code: string) => {
      const result = await request<{ token?: string; expiresAt?: string; user?: unknown }>("/oauth/exchange", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ code }),
      });
      persistTokenFromResult(result);
      return result;
    },
    listOrganizations: () => request<AuthOrganizationMembership[]>("/organizations"),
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