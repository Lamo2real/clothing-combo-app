#!/usr/bin/env bash
# Tests check-cdn-key.sh with throwaway keys and a fake aws that serves them.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0

mkdir -p "${tmp}/bin"
cat >"${tmp}/bin/aws" <<'SH'
#!/usr/bin/env bash
case "$*" in *"ssm get-parameter"*) cat "$KEYS/private" ;; *) cat "$KEYS/public" ;; esac
SH
chmod +x "${tmp}/bin/aws"
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "${tmp}/private" 2>/dev/null
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "${tmp}/other" 2>/dev/null

check() { KEYS="$tmp" PATH="${tmp}/bin:${PATH}" PRIVATE_PARAM=/x/private KEY_PAIR_ID=KTEST bash "${here}/check-cdn-key.sh" >"${tmp}/log" 2>&1; }

openssl pkey -in "${tmp}/private" -pubout -out "${tmp}/public"
check || { echo "FAIL: a matching pair passes"; failed=1; }
grep -q 'BEGIN' "${tmp}/log" && { echo "FAIL: a key was printed"; failed=1; }
openssl pkey -in "${tmp}/other" -pubout -out "${tmp}/public"
if check; then echo "FAIL: a mismatched pair must fail"; failed=1; fi

[ "$failed" = 0 ] && echo "check-cdn-key: all passed"
exit "$failed"
