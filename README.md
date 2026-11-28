# EventHub

Event management app. Organizers create and manage events, participants find them and register.

## What it does

- **Roles:** PARTICIPANT, ORGANIZER and ADMIN, each including the rights of the one before. Organizer sign-up needs admin approval.
- **Events:** start/end times, managed locations with an optional maximum capacity, categories and tags. Events at the same location cannot overlap (enforced by a PostgreSQL exclusion constraint). Cover images are re-encoded to WebP.
- **Registrations:** capacity, duplicate and past-event rules are enforced under concurrency. Participants can cancel. The owner and admins see the attendee list.
- **Dashboard** for organizers and participants.
- **Calendar:** `.ics` export and a private feed URL.
- **Notifications:** a side panel updated live over SSE.
- **Themes:** stored server-side, edited by admins at runtime.
- **Security features:** TOTP 2FA with recovery codes, passkeys.
- **Administration:** user and role management (the last admin is protected), password reset with forced change, event hand-over, audit log.
- **GDPR:** data export and self-deletion.

## Quick start (Docker)

```bash
cp .env.example .env
```

Edit `.env`: set `POSTGRES_PASSWORD` and `MFA_ENCRYPTION_KEY`.

```bash
openssl rand -base64 32
```

```bash
docker compose up --build -d
```

Get the one-time setup token (or set `SETUP_TOKEN` in `.env` beforehand):

```bash
docker compose logs backend | grep "Setup token"
```

Open http://localhost:8080. You are sent to `/setup`, which creates the admin and the first organizer. Data persists in the `pgdata` volume.

## Configuration

Set in `.env` (see `.env.example`).

| Variable | Default | Purpose |
|---|---|---|
| `POSTGRES_DB` | `eventhub` | Database name, created on first start |
| `POSTGRES_USER` | `eventhub` | Database user |
| `POSTGRES_PASSWORD` | `change-me-db-password` | Database password. Change it. |
| `MFA_ENCRYPTION_KEY` | placeholder | 32 bytes, base64. Encrypts TOTP secrets. Required. |
| `SETUP_TOKEN` | empty | Fixed one-time setup token. If empty, one is generated and printed in the backend logs. |
| `APP_ORIGIN` | `http://localhost:8080` | Public URL of the app. Must match what the browser shows (passkeys, Origin check). |
| `WEBAUTHN_RP_ID` | `localhost` | Passkey relying party ID (your domain). |
| `WEBAUTHN_RP_NAME` | `EventHub` | Passkey relying party name |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS so cookies get the Secure flag |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `10` | Sign-in attempts per minute per IP. Raise only for automated tests. |
| `HTTP_PORT` | `8080` | Host port of the web container |

Passkeys need HTTPS on anything other than `localhost`, so set `APP_ORIGIN`, `WEBAUTHN_RP_ID` and `COOKIE_SECURE` together when you deploy.

## Local development

Node 24 (see `.nvmrc`). With nvm installed through Homebrew, nvm is not added to your shell profile automatically. Add the two lines from `brew info nvm` to `~/.zshrc` (or your profile) yourself:

```bash
export NVM_DIR="$HOME/.nvm"
[ -s "/opt/homebrew/opt/nvm/nvm.sh" ] && \. "/opt/homebrew/opt/nvm/nvm.sh"
```

Then install the version from `.nvmrc`:

```bash
nvm install
```

Start the API on http://localhost:3000. If missing, it starts a dev PostgreSQL container `eventhub-devdb` on port 55432. The dev setup token is `dev-setup-token-1234`.

```bash
bash scripts/dev-backend.sh
```

Start Angular on http://localhost:4200, proxying `/api` to the backend:

```bash
bash scripts/dev-frontend.sh
```

Migrations in `backend/src/database/migrations` run at startup. Swagger is at http://localhost:3000/api/docs.

## Tests

Backend unit tests:

```bash
cd backend && npm test
```

Backend integration tests (Testcontainers, needs Docker):

```bash
cd backend && npm run test:e2e
```

Frontend:

```bash
cd frontend && npx ng test --watch=false
```

End-to-end (Playwright against the Compose stack). Start the stack from the repository root:

```bash
AUTH_RATE_LIMIT_PER_MINUTE=1000 SETUP_TOKEN=local-compose-token-0123456789 docker compose up --build -d --wait
```

Then in `e2e/`:

```bash
npm ci
```

```bash
npx playwright install chromium
```

```bash
npx playwright test
```

E2E settings come from environment variables: `BASE_URL`, `SETUP_TOKEN`, `E2E_ADMIN_USER`, `E2E_ADMIN_PASSWORD`, `E2E_ORGANIZER_USER`, `E2E_ORGANIZER_PASSWORD` and more. See `e2e/tests/helpers.ts`.

CI (`.github/workflows/ci.yml`) runs lint, all of the above and the production builds.

## API overview

- REST under `/api`. Interactive docs (Swagger) at `/api/docs`.
- Authentication is a cookie session. Write requests must send the CSRF token in the `X-XSRF-TOKEN` header.
- Errors share one shape:

```json
{ "statusCode": 400, "error": "Bad Request", "message": "...", "details": [{ "field": "title", "message": "..." }], "code": "OPTIONAL_CODE" }
```

| Status | Meaning |
|---|---|
| 400 | Validation failed |
| 401 / 403 | Not signed in / not allowed |
| 404 | Not found |
| 409 | Duplicate, event full, location overlap, last admin |
| 410 | Setup already done |
| 413 / 415 | Image too large / unsupported type |
| 422 | Event started, or capacity rule violated |
| 429 | Rate limit |

## Security notes

- Passwords hashed with argon2id.
- Server-side sessions with hashed tokens: 30 minutes idle, 7 days absolute.
- Cookies are `SameSite=Strict`, plus double-submit CSRF token and Origin check.
- helmet with a strict CSP on the API and an nginx CSP for the frontend. Angular critical-CSS inlining is disabled because of the CSP.
- Rate limits, stricter on sign-in.
- TOTP secrets encrypted with AES-256-GCM, with replay protection.
- Theme tokens are whitelisted before being applied.

## Project structure

```
backend/      NestJS 12, TypeORM, PostgreSQL 17
  src/        feature modules: auth, mfa, passkeys, setup, users, organizer-requests,
              locations, categories, events, registrations, dashboard, calendar,
              notifications, themes, admin, audit, account, health
  src/database/migrations/
frontend/     Angular 22, Angular Material
  src/app/    core/ (services), features/, layout/, shared/ (form errors, validators)
e2e/          Playwright tests
scripts/      dev-backend.sh, dev-frontend.sh
docker-compose.yml   db, backend, frontend (nginx serving Angular, proxying /api)
```

## Ideas for later

- Waitlist
- Email notifications
- i18n (Romanian / English)
- HTTPS reverse proxy (Caddy)
- Recurring events
