#!/usr/bin/env bash
# Tests check-cargo-lock.py: dropping a crate passes; a new crate, version or checksum fails.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0

pkg() { printf '[[package]]\nname = "%s"\nversion = "%s"\nchecksum = "%s"\n\n' "$@"; }
{ pkg a 1.0.0 x; pkg b 2.0.0 y; } >"${tmp}/committed"
check() { python3 -I "${here}/check-cargo-lock.py" "${tmp}/committed" "${tmp}/resolved" >/dev/null 2>&1; }

pkg a 1.0.0 x >"${tmp}/resolved"
check || { echo "FAIL: dropping an unused crate passes"; failed=1; }
for bad in "c 1.0.0 z" "a 1.0.1 x" "a 1.0.0 other"; do
  # shellcheck disable=SC2086
  pkg $bad >"${tmp}/resolved"
  if check; then echo "FAIL: ${bad} must fail"; failed=1; fi
done
: >"${tmp}/resolved"
if check; then echo "FAIL: an empty lock must fail"; failed=1; fi
# The committed lock pins every direct dependency.
for crate in tauri tauri-build tauri-plugin-opener tauri-plugin-updater tauri-plugin-window-state serde_json url; do
  grep -qx "name = \"${crate}\"" "${here}/../desktop/src-tauri/Cargo.lock" || { echo "FAIL: ${crate} is not locked"; failed=1; }
done

[ "$failed" = 0 ] && echo "cargo lock check: all passed"
exit "$failed"
