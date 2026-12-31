#!/usr/bin/env bash
# Checks the live app from outside, with no credentials.
#   APP_URL  https://<distribution domain>
#   VERSION  the commit just deployed
#   TRIES, DELAY  optional, for a cold start or an edge still catching up
set -euo pipefail
: "${APP_URL:?APP_URL must be set}" "${VERSION:?VERSION must be set}"
url="${APP_URL%/}"
TRIES="${TRIES:-10}"
DELAY="${DELAY:-10}"

retry() {
  local attempt
  for ((attempt = 1; attempt <= TRIES; attempt++)); do
    "$@" && return 0
    [ "$attempt" -lt "$TRIES" ] && sleep "$DELAY"
  done
  echo "::error::Smoke test failed: $*" >&2
  return 1
}

status() { curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$1" || echo 000; }
has_status() { local got; got="$(status "$1")"; [ "$got" = "$2" ] || { echo "$1 answered ${got}, expected $2"; return 1; }; }
healthy() { curl -fsS --max-time 15 "${url}/v1/health" | jq -e --arg v "$VERSION" '.ok == true and .version == $v' >/dev/null; }
configured() { curl -fsS --max-time 15 "${url}/config.json" | jq -e '.userPoolId and .userPoolClientId and .region' >/dev/null; }
headers() {
  local got
  got="$(curl -fsS --max-time 15 -o /dev/null -D - "${url}/" | tr -d '\r' | tr '[:upper:]' '[:lower:]')"
  grep -q "^content-security-policy: default-src 'self'" <<<"$got" && grep -q '^permissions-policy: camera=(self)' <<<"$got"
}

retry healthy
retry configured
retry headers
# A route the app handles itself still gets the app; the API and images refuse strangers.
retry has_status "${url}/wardrobe" 200
retry has_status "${url}/v1/me" 401
retry has_status "${url}/img/nobody/none.webp" 403
# A missing installer is missing: never the app's own page saved as a program.
retry has_status "${url}/downloads/none.dmg" 404
echo "Smoke test passed."
