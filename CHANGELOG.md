# Changelog

All notable changes to `@backant-app/auth-sdk` are documented in this file.

## [0.2.0] - 2026-12-04

### Added
- Built-in Cloudflare R2 storage client (`auth.storage.upload`, `getSignedUrl`, `list`, `get`, `delete`) with automatic multipart chunked upload above 10 MB and progress callbacks.
- Organization context (`setOrganizationId`, `listOrganizations`, invitation accept/reject) and Live Query header bridge (`getLiveQueryAuthHeaders`).
- OAuth (`google`, `github`) code exchange, TOTP MFA enrollment/challenge/recovery codes, email verification, password reset, and magic link flows.
