#!/usr/bin/env bash
# Install the two collectors as cron jobs on the server.
# Re-running replaces the same file; no other cron entries are touched.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -f "$ROOT/.env.local" ]]; then
  # shellcheck disable=SC1091
  source "$ROOT/.env.local"
fi

SERVER="${SERVER:?Set SERVER=user@host in .env.local or the environment}"
WEB="${WEB_ROOT:-/var/www/ai-ops}"
OPS="${OPS_ROOT:-/opt/ai-ops}"
SITE_HOST="${SITE_HOST:-localhost}"
LOG_DIR="${LOG_DIR:-/var/log/nginx}"
AI_BASE_URL="${AI_BASE_URL:-http://127.0.0.1:3000/v1}"
AI_HOST="${AI_HOST:-localhost}"

ssh "$SERVER" "cat > /etc/cron.d/ai-ops <<'CRON'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
AI_BASE_URL=$AI_BASE_URL
AI_HOST=$AI_HOST
AI_INSECURE=${AI_INSECURE:-0}
# Radar: three attempts each morning; skip if a full AI result already exists.
0 8 * * *  root flock -n /tmp/ai-ops-radar.lock timeout 420 python3 $OPS/radar/collect.py --skip-if-full --apps $WEB/data/apps.json --out $WEB/radar/data >> /var/log/ai-ops-radar.log 2>&1
30 8 * * * root flock -n /tmp/ai-ops-radar.lock timeout 420 python3 $OPS/radar/collect.py --skip-if-full --apps $WEB/data/apps.json --out $WEB/radar/data >> /var/log/ai-ops-radar.log 2>&1
0 9 * * *  root flock -n /tmp/ai-ops-radar.lock timeout 420 python3 $OPS/radar/collect.py --skip-if-full --apps $WEB/data/apps.json --out $WEB/radar/data >> /var/log/ai-ops-radar.log 2>&1
# Cockpit: every Monday 08:05.
5 8 * * 1  root flock -n /tmp/ai-ops-cockpit.lock timeout 900 python3 $OPS/cockpit/collect.py --apps $WEB/data/apps.json --logs $LOG_DIR --portal-home $WEB/index.html --portal-catalog $WEB/apps-all.html --internal-host $SITE_HOST --out $WEB/cockpit/data >> /var/log/ai-ops-cockpit.log 2>&1
CRON
rm -f /etc/cron.d/aihot-aiops
chmod 644 /etc/cron.d/ai-ops
echo 'installed /etc/cron.d/ai-ops'; cat /etc/cron.d/ai-ops"
