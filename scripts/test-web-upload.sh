#!/usr/bin/env bash
# Tests write-web-config.sh and upload-web.sh against a fake aws that only records its calls.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0
fail() { echo "FAIL: $1"; failed=1; }

mkdir -p "${tmp}/bin" "${tmp}/dist/assets"
cat >"${tmp}/bin/aws" <<'SH'
#!/usr/bin/env bash
echo "$*" >>"$CALLS"
case "$*" in *create-invalidation*) echo INV ;; esac
SH
chmod +x "${tmp}/bin/aws"
touch "${tmp}/dist/index.html" "${tmp}/dist/sw.js" "${tmp}/dist/manifest.webmanifest" "${tmp}/dist/assets/app.js"

printf '{"region":{"value":"eu-north-1"},"user_pool_id":{"value":"pool"},"user_pool_client_id":{"value":"client"}}' >"${tmp}/outputs.json"
TF_OUTPUTS_FILE="${tmp}/outputs.json" DIST_DIR="${tmp}/dist" bash "${here}/write-web-config.sh"
jq -e '. == {region: "eu-north-1", userPoolId: "pool", userPoolClientId: "client"}' "${tmp}/dist/config.json" >/dev/null \
  || fail "config.json has the RuntimeConfig shape"
printf '{"region":{"value":"eu-north-1"}}' >"${tmp}/short.json"
if TF_OUTPUTS_FILE="${tmp}/short.json" DIST_DIR="${tmp}/dist" bash "${here}/write-web-config.sh" 2>/dev/null; then
  fail "a missing output must stop the upload"
fi
TF_OUTPUTS_FILE="${tmp}/outputs.json" DIST_DIR="${tmp}/dist" bash "${here}/write-web-config.sh"

CALLS="${tmp}/calls" PATH="${tmp}/bin:${PATH}" WEB_BUCKET=web DISTRIBUTION_ID=dist DIST_DIR="${tmp}/dist" \
  bash "${here}/upload-web.sh"

has() { grep -q -- "$1" "${tmp}/calls" || fail "expected a call matching: $1"; }
has 's3 sync .*/assets s3://web/assets --cache-control public, max-age=31536000, immutable'
has 's3 cp .*/index.html s3://web/index.html --cache-control no-cache'
has 's3 cp .*/sw.js s3://web/sw.js --cache-control no-cache'
has 's3 cp .*/config.json s3://web/config.json --cache-control no-store'
has 's3 cp .*/manifest.webmanifest .* --content-type application/manifest+json'
has 'cloudfront create-invalidation --distribution-id dist'
# The one call that deletes leaves the hashed assets and the entry pages alone.
[ "$(grep -c -- '--delete' "${tmp}/calls")" = 1 ] || fail "exactly one deleting sync"
grep -- '--delete' "${tmp}/calls" | grep -q -- '--exclude assets/\*' || fail "assets are never deleted"
grep -- '--delete' "${tmp}/calls" | grep -q -- '--exclude downloads/\*' || fail "downloads are never deleted"
! grep -qE 's3 rm|s3://web/downloads' "${tmp}/calls" || fail "the web upload never touches downloads/"
assets_at="$(grep -n 's3://web/assets' "${tmp}/calls" | cut -d: -f1)"
index_at="$(grep -n 's3://web/index.html' "${tmp}/calls" | cut -d: -f1)"
[ "$assets_at" -lt "$index_at" ] || fail "assets go up before index.html"

rm -- "${tmp:?}/dist/sw.js"
if CALLS="${tmp}/calls" PATH="${tmp}/bin:${PATH}" WEB_BUCKET=web DISTRIBUTION_ID=dist DIST_DIR="${tmp}/dist" \
  bash "${here}/upload-web.sh" 2>/dev/null; then
  fail "a build without a service worker must not be uploaded"
fi

[ "$failed" = 0 ] && echo "web upload: all passed"
exit "$failed"
