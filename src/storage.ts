export interface AuthTokenStorage {
  getAccessToken(): string | null;
  setAccessToken(token: string | null): void;
  getOrganizationId(): string | null;
  setOrganizationId(organizationId: string | null): void;
}

export function createMemoryAuthStorage(): AuthTokenStorage {
  let accessToken: string | null = null;
  let organizationId: string | null = null;
  return {
    getAccessToken: () => accessToken,
    setAccessToken: (token) => { accessToken = token; },
    getOrganizationId: () => organizationId,
    setOrganizationId: (value) => { organizationId = value; },
  };
}

export function createLocalStorageAuthStorage(prefix = "backant.auth"): AuthTokenStorage | null {
  if (typeof globalThis.localStorage === "undefined") return null;
  const tokenKey = `${prefix}.accessToken`;
  const orgKey = `${prefix}.organizationId`;
  return {
    getAccessToken: () => globalThis.localStorage.getItem(tokenKey),
    setAccessToken: (token) => {
      if (!token) globalThis.localStorage.removeItem(tokenKey);
      else globalThis.localStorage.setItem(tokenKey, token);
    },
    getOrganizationId: () => globalThis.localStorage.getItem(orgKey),
    setOrganizationId: (organizationId) => {
      if (!organizationId) globalThis.localStorage.removeItem(orgKey);
      else globalThis.localStorage.setItem(orgKey, organizationId);
    },
  };
}