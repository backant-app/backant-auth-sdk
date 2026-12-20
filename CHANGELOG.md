# Changelog

All notable changes to `@backant-app/auth-sdk` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.3] - 2026-12-20

### Changed
- Switched npm publishing to GitHub Actions OIDC Trusted Publishing.

## [0.2.2] - 2026-12-20

### Added
- **`auth.deleteAccount()`**: Permanently deletes the signed-in application user via `DELETE /me` and clears the stored access token.

## [0.2.1] - 2026-12-15

### Improved
- **`getOAuthStartUrl` Origin-Aware Redirects**: Automatically forwards `window.location.origin` (or explicit `options.redirectBaseUrl`) as `?redirectBaseUrl=...` so multi-environment frontends (`localhost`, preview/dev domains, and production) return to the origin that initiated OAuth.

## [0.2.0] - 2026-12-04

### Added
- Built-in Cloudflare R2 storage client (`auth.storage.upload`, `getSignedUrl`, `list`, `get`, `delete`) with automatic multipart chunked upload above 10 MB and progress callbacks.
- Organization context (`setOrganizationId`, `listOrganizations`, invitation accept/reject) and Live Query header bridge (`getLiveQueryAuthHeaders`).
- OAuth (`google`, `github`) code exchange, TOTP MFA enrollment/challenge/recovery codes, email verification, password reset, and magic link flows.

## [0.1.0] - 2026-12-02

### Added
- Initial public release under `@backant-app/auth-sdk` with `createAuthSDK`, automatic session token persistence and refresh, OAuth code exchange, `logoutAll`, `disableMfa`, and organization TypeScript definitions.
