#!/usr/bin/env bash
# Runs the API in watch mode against a local PostgreSQL (see README: "Develop without Docker for the app").
set -euo pipefail
cd "$(dirname "$0")/../backend"

# Use the Node version from .nvmrc when nvm is installed but not loaded in this shell.
if ! command -v node >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  for f in "$NVM_DIR/nvm.sh" /opt/homebrew/opt/nvm/nvm.sh; do
    # shellcheck disable=SC1090
    if [ -s "$f" ]; then . "$f" >/dev/null; nvm use >/dev/null; break; fi
  done
fi

# A throwaway PostgreSQL for development, started on first use (data lives in the container).
if [ -z "${DB_HOST:-}" ] && command -v docker >/dev/null 2>&1; then
  if ! docker ps --format '{{.Names}}' | grep -qx eventhub-devdb; then
    docker start eventhub-devdb >/dev/null 2>&1 || docker run -d --name eventhub-devdb \
      -e POSTGRES_DB=eventhub -e POSTGRES_USER=eventhub -e POSTGRES_PASSWORD=devpass \
      -p 55432:5432 postgres:17-alpine >/dev/null
    until docker exec eventhub-devdb pg_isready -U eventhub >/dev/null 2>&1; do sleep 1; done
  fi
fi

export DB_HOST="${DB_HOST:-localhost}"
export DB_PORT="${DB_PORT:-55432}"
export DB_NAME="${DB_NAME:-eventhub}"
export DB_USER="${DB_USER:-eventhub}"
export DB_PASSWORD="${DB_PASSWORD:-devpass}"
# Development-only key. Never use it anywhere else.
export MFA_ENCRYPTION_KEY="${MFA_ENCRYPTION_KEY:-ZGV2LW9ubHkta2V5LWRvLW5vdC11c2UtaW4tcHJvZCE=}"
export SETUP_TOKEN="${SETUP_TOKEN:-dev-setup-token-1234}"
export APP_ORIGIN="${APP_ORIGIN:-http://localhost:4200}"
export WEBAUTHN_RP_ID="${WEBAUTHN_RP_ID:-localhost}"
export PORT="${PORT:-3000}"

exec npm run start:dev
