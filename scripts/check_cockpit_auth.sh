#!/usr/bin/env bash
# Verify that the cockpit is protected.
# Usage: bash scripts/check_cockpit_auth.sh https://example.com/web/cockpit/ user pass
set -euo pipefail
URL="${1:?usage: $0 URL USER PASS}"
USER="${2:?usage: $0 URL USER PASS}"
PASS="${3:?usage: $0 URL USER PASS}"
DATA_URL="${URL%/}/data/latest.json"

code=$(curl -sk -o /dev/null -w '%{http_code}' "$URL")
[[ "$code" == "401" ]] || { echo "FAIL: $URL without auth returned $code (expected 401)"; exit 1; }

code=$(curl -sk -o /dev/null -w '%{http_code}' "$DATA_URL")
[[ "$code" == "401" ]] || { echo "FAIL: $DATA_URL without auth returned $code (expected 401)"; exit 1; }

code=$(curl -sk -u "$USER:$PASS" -o /dev/null -w '%{http_code}' "$URL")
[[ "$code" == "200" ]] || { echo "FAIL: $URL with auth returned $code (expected 200)"; exit 1; }

echo "OK: cockpit requires auth and accepts valid credentials"
