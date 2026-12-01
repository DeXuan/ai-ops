#!/usr/bin/env bash
# Build the three apps and upload static files + collectors.
#
# Configure once in .env.local (gitignored):
#   SERVER=user@your-server
#   WEB_ROOT=/var/www/ai-ops
#   OPS_ROOT=/opt/ai-ops
#
# Usage:
#   bash scripts/deploy.sh              # build + upload
#   bash scripts/deploy.sh --build-only # build only
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [[ -f "$ROOT/.env.local" ]]; then
  # shellcheck disable=SC1091
  source "$ROOT/.env.local"
fi

SERVER="${SERVER:?Set SERVER=user@host in .env.local or the environment}"
WEB="${WEB_ROOT:-/var/www/ai-ops}"
OPS="${OPS_ROOT:-/opt/ai-ops}"

python scripts/build_app.py radar
python scripts/build_app.py moneyx
python scripts/build_app.py cockpit

if [[ "${1:-}" == "--build-only" ]]; then
  echo "build only: done"
  exit 0
fi

ssh "$SERVER" "mkdir -p '$WEB/radar/data' '$WEB/moneyx' '$WEB/cockpit/data' '$OPS/cockpit' '$OPS/radar' '$OPS/shared'"
scp -q radar/dist/index.html "$SERVER:$WEB/radar/index.html"
scp -q moneyx/dist/index.html "$SERVER:$WEB/moneyx/index.html"
scp -q cockpit/dist/index.html "$SERVER:$WEB/cockpit/index.html"
scp -q shared/llm.py "$SERVER:$OPS/shared/llm.py"
scp -q shared/ai_guard.py "$SERVER:$OPS/shared/ai_guard.py"
scp -q radar/collect.py "$SERVER:$OPS/radar/collect.py"
scp -q cockpit/collect.py "$SERVER:$OPS/cockpit/collect.py"
scp -q cockpit/probe.py "$SERVER:$OPS/cockpit/probe.py"

echo "uploaded to $SERVER:$WEB"
echo "Next:"
echo "  ssh $SERVER 'cd $OPS/radar && python3 collect.py --apps $WEB/data/apps.json --out $WEB/radar/data'"
echo "  ssh $SERVER 'python3 $OPS/cockpit/collect.py --apps $WEB/data/apps.json --logs /var/log/nginx --portal-home $WEB/index.html --portal-catalog $WEB/apps-all.html --internal-host ${SITE_HOST:-localhost} --out $WEB/cockpit/data'"
echo "  bash scripts/install_cron.sh   # optional, installs daily/weekly jobs"
echo "Security: apply deploy/nginx-cockpit.conf and run scripts/check_cockpit_auth.sh"
