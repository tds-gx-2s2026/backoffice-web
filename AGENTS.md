# Backoffice Web — Agent Instructions

## Purpose and ownership

Web app for UdeSA-X administrators: admin login, administrator management, user
search and detail (with follower and post counts), suspension and reactivation,
and user export. It owns no data. Every
action goes through the API Gateway under `/api/identity/...`.

## Context and decisions

Before a non-trivial change, read the linked Issue and its acceptance criteria,
the current code, tests and README, and the Gateway/Identity contract it uses.
Cross-service decisions are recorded in `udesa-x/docs/` (index, ADRs and specs).

Do not invent unresolved product, UX, API or security decisions. Present the
options to the team and agree before implementing.

## Architecture

React, TypeScript and Vite single-page app.

- `src/api/`: HTTP clients and the Gateway base URL.
- `src/auth/`: session context and token refresh.
- `src/pages/` and `src/components/`: screens and shared UI.
- `src/routes/`: protected routes.

The deployed app only talks to the Gateway (`VITE_GATEWAY_URL`).
`VITE_API_BASE_URL`, which points straight at identity-service, is only an
explicit option for local development. Never put an internal API key or any
secret in frontend code or in `VITE_*` variables: they end up in the public
bundle.

## Security

Hiding an option in the UI is not authorization. The Gateway and Identity check
roles on every request; the backoffice must handle `401` (session ended) and
`403` (role not allowed) without assuming success.

## Testing

Unit and component tests use Vitest and Testing Library. CI fails below 85% in
statements, branches, functions or lines. The admin golden path has a
Playwright E2E suite (`npm run e2e`). It is read-only and run by hand before a
release or demo; credentials come from `E2E_*` environment variables and are
never committed.

## Deploy

A push to `main` runs tests, builds with the public Gateway URL, syncs `dist/`
to the S3 bucket `tds-group-2-frontend` and invalidates the CloudFront cache.
See the architecture overview in `udesa-x/docs/arquitectura.md`.

## Git hygiene and Definition of Done

Work on short-lived branches and merge through PRs into `main`, with review from
another team member. Before merging, the acceptance criteria are met with
evidence, tests are green, and the README reflects any change in setup or
behavior.

## Verification

```bash
npm ci
npm run lint
npx tsc -b
npm run test:coverage
npm run build
```
