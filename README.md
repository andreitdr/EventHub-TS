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

Build and start the app (creates `.env` from `.env.example` on first run):

```bash
bash scripts/start.sh
```

Or by hand:

```bash
docker compose up --build -d --wait
```

```bash
docker compose logs backend | grep "Setup token"
```

Open http://localhost:8080. You are sent to `/setup`, a short wizard:

1. **Setup token.** The script prints it (or set `SETUP_TOKEN` in `.env` beforehand). It is the only thing you copy.
2. **Database.** The page lists the PostgreSQL servers it finds: the bundled one, and any on the Docker host's usual ports. You can also scan a host and port range, or enter a connection by hand.
   - **Create a new database**: EventHub signs in as a superuser and creates its own role (not a superuser) and database, then runs the migrations as that role. The bundled server needs no password: its superuser password is generated into a private volume, used only by the backend, and removed from the server once setup is done.
   - **Use an existing database**: for managed PostgreSQL. EventHub checks the role's rights, then runs the migrations. An existing EventHub database (a reinstall) is taken over as it is.
3. **Administrator.** The admin is also an organizer. A separate organizer account is optional.

The connection and the generated secrets are saved in `/app/data/eventhub.json` (the `appdata` volume, readable only by the app). Accounts and all other data are in PostgreSQL. To reach the bundled database as a superuser after setup:

```bash
docker compose exec db psql -U postgres
```

Upgrading a stack created before the setup wizard: its `pgdata` volume keeps the old `eventhub` user, so the bundled server's generated password does not apply to it. On the setup page choose **Use an existing database** and enter the old `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` from your `.env`: the data is kept. Keep `MFA_ENCRYPTION_KEY` in `.env` too, or two-step sign-in secrets can no longer be read. To start from scratch instead (this deletes all data):

```bash
docker compose down -v
```

## Configuration

Everything in `.env` is optional (see `.env.example`). The database is chosen on the setup page.

| Variable | Default | Purpose |
|---|---|---|
| `SETUP_TOKEN` | empty | Fixed one-time setup token. If empty, one is generated, saved in the config file until setup is done, and printed in the backend logs. |
| `APP_ORIGIN` | `http://localhost:8080` | Public URL of the app. Must match what the browser shows (passkeys, Origin check). |
| `WEBAUTHN_RP_ID` | `localhost` | Passkey relying party ID (your domain). |
| `WEBAUTHN_RP_NAME` | `EventHub` | Passkey relying party name |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS so cookies get the Secure flag |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `10` | Sign-in attempts per minute per IP. Raise only for automated tests. |
| `MFA_ENCRYPTION_KEY` | generated | 32 bytes, base64. Encrypts TOTP secrets. Generated into the config file if not set. Never change it once in use. |
| `HTTP_PORT` | `8080` | Host port of the web container |

Passkeys need HTTPS on anything other than `localhost`, so set `APP_ORIGIN`, `WEBAUTHN_RP_ID` and `COOKIE_SECURE` together when you deploy.

The backend also reads `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` and `DB_SSL` (`disable`, `require` or `verify-full`). When `DB_HOST` is set they win over the config file and the database step of setup is skipped. Tests and `scripts/dev-backend.sh` use this.

## Build from source

You need Git, Docker (with Compose) and Node 24 (see `.nvmrc`). Prepare your system once, then follow the common steps.

### macOS

Requires [Homebrew](https://brew.sh).

```bash
brew install git nvm
```

```bash
brew install --cask docker-desktop
```

Start Docker Desktop:

```bash
open -a Docker
```

Homebrew does not add nvm to your shell profile. Add it to `~/.zshrc`:

```bash
mkdir -p ~/.nvm
cat >> ~/.zshrc <<'PROFILE'
export NVM_DIR="$HOME/.nvm"
[ -s "$(brew --prefix nvm)/nvm.sh" ] && . "$(brew --prefix nvm)/nvm.sh"
PROFILE
source ~/.zshrc
```

### Linux

These commands are for Debian and Ubuntu. On other distributions, install `git` and `curl` with your package manager.

```bash
sudo apt-get update && sudo apt-get install -y git curl ca-certificates openssl
```

Install Docker Engine and Compose with [Docker's install script](https://docs.docker.com/engine/install/):

```bash
curl -fsSL https://get.docker.com | sudo sh
```

Allow your user to run Docker without `sudo` (this group has root-level access), then log out and back in:

```bash
sudo usermod -aG docker "$USER"
```

Install nvm, then open a new terminal:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash
```

### Windows

Run these in PowerShell:

```powershell
winget install --id Git.Git -e
```

```powershell
winget install --id Docker.DockerDesktop -e
```

```powershell
winget install --id CoreyButler.NVMforWindows -e
```

Restart Windows if asked, and start Docker Desktop. Then, in a new PowerShell window:

```powershell
nvm install 24
```

```powershell
nvm use 24
```

Run all the following commands, including those in [Quick start](#quick-start-docker) and [Tests](#tests), in **Git Bash**, because the scripts are Bash scripts.

### Common steps

Clone the repository and enter its folder. On macOS and Linux, install the Node version from `.nvmrc` (Windows already has it):

```bash
nvm install
```

Install the dependencies:

```bash
(cd backend && npm ci) && (cd frontend && npm ci)
```

Build both apps (output in `backend/dist` and `frontend/dist`):

```bash
(cd backend && npm run build) && (cd frontend && npm run build)
```

### Run in development

Start the API on http://localhost:3000. Unless `DB_HOST` is set, it starts a dev PostgreSQL container `eventhub-devdb` on port 55432. The dev setup token is `dev-setup-token-1234`.

```bash
bash scripts/dev-backend.sh
```

In a second terminal, start Angular on http://localhost:4200, proxying `/api` to the backend:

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
