#!/usr/bin/env bash
# Runs the Angular dev server on :4200, proxying /api to the backend on :3000.
set -euo pipefail
cd "$(dirname "$0")/../frontend"

if ! command -v node >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  for f in "$NVM_DIR/nvm.sh" /opt/homebrew/opt/nvm/nvm.sh; do
    # shellcheck disable=SC1090
    if [ -s "$f" ]; then . "$f" >/dev/null; nvm use >/dev/null; break; fi
  done
fi

exec npx ng serve --proxy-config proxy.conf.json --port 4200
