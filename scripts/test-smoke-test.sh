#!/usr/bin/env bash
# Tests smoke-test.sh against a fake curl that plays a healthy app, then one with a single fault at a time.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0

mkdir -p "${tmp}/bin"
cat >"${tmp}/bin/curl" <<'SH'
#!/usr/bin/env bash
url="${*: -1}"
case "$*" in
  *"-D -"*) printf "content-security-policy: default-src 'self'; x\r\npermissions-policy: camera=(self)\r\n" ;;
  *http_code*)
    case "$url" in
      */v1/me) echo "${ME:-401}" ;;
      */img/*) echo "${IMG:-403}" ;;
      */downloads/*) echo "${DOWNLOAD:-404}" ;;
      *) echo 200 ;;
    esac ;;
  *health*) printf '{"ok":true,"version":"%s"}' "${LIVE:-abc}" ;;
  *config.json*) echo '{"region":"r","userPoolId":"p","userPoolClientId":"c"}' ;;
esac
SH
chmod +x "${tmp}/bin/curl"

smoke() { env "$@" PATH="${tmp}/bin:${PATH}" APP_URL=https://app.example.test VERSION=abc TRIES=1 DELAY=0 bash "${here}/smoke-test.sh" >/dev/null 2>&1; }

smoke OK=1 || { echo "FAIL: a healthy app passes"; failed=1; }
for fault in LIVE=old ME=200 IMG=200 DOWNLOAD=200; do
  if smoke "$fault"; then echo "FAIL: ${fault} must fail the smoke test"; failed=1; fi
done

[ "$failed" = 0 ] && echo "smoke test: all passed"
exit "$failed"
