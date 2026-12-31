#!/usr/bin/env bash
# Tests publish-desktop.sh against a fake aws, and checks that the desktop workflow keeps its promises.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0
fail() { echo "FAIL: $1"; failed=1; }

mkdir -p "${tmp}/bin" "${tmp}/build/desktop-mac" "${tmp}/build/desktop-windows"
cat >"${tmp}/bin/aws" <<'SH'
#!/usr/bin/env bash
echo "$*" >>"$CALLS"
case "$*" in
  *head-object*) echo "${SIZE:-1234}" ;;
  *create-invalidation*) echo INV ;;
  "s3 cp "*.json*) cat "$3" >"${KEEP}/$(basename "$4")" ;;
esac
SH
chmod +x "${tmp}/bin/aws"
echo dmg >"${tmp}/build/desktop-mac/Wardrobe.dmg"
echo exe >"${tmp}/build/desktop-windows/Wardrobe-Setup.exe"

publish() {
  : >"${tmp}/calls"
  env "$@" CALLS="${tmp}/calls" KEEP="$tmp" PATH="${tmp}/bin:${PATH}" BUILD_DIR="${tmp}/build" WEB_BUCKET=web \
    DISTRIBUTION_ID=dist APP_URL=https://app.example.test/ VERSION=1.7.0 bash "${here}/publish-desktop.sh" >/dev/null 2>&1
}
has() { grep -q -- "$1" "${tmp}/calls" || fail "expected a call matching: $1"; }

publish OK=1 || fail "publishes without an update key"
has 's3 cp .*/Wardrobe.dmg s3://web/downloads/Wardrobe.dmg --cache-control public, max-age=300'
has 's3 cp .*/Wardrobe-Setup.exe s3://web/downloads/Wardrobe-Setup.exe --cache-control public, max-age=300'
has 's3://web/downloads/manifest.json --cache-control no-store'
has "cloudfront create-invalidation --distribution-id dist --paths /downloads/\*"
! grep -q 'latest.json' "${tmp}/calls" || fail "no latest.json without signed bundles"
! grep -q -- ' s3://web/[a-ce-z]' "${tmp}/calls" || fail "only downloads/ is written"
! grep -qE 's3 (rm|sync)|delete' "${tmp}/calls" || fail "nothing is deleted"
jq -e '.version == "1.7.0" and .files.mac == {path: "/downloads/Wardrobe.dmg", size: 1234} and .files.windows.path == "/downloads/Wardrobe-Setup.exe"' \
  "${tmp}/manifest.json" >/dev/null || fail "the manifest lists both files"

for os in mac windows; do
  echo bundle >"${tmp}/build/desktop-${os}/update.bin"
  echo "sig-${os}" >"${tmp}/build/desktop-${os}/update.sig"
done
publish OK=1 || fail "publishes with signed bundles"
jq -e '.version == "1.7.0" and .platforms["darwin-aarch64"].signature == "sig-mac"
  and .platforms["windows-x86_64"].url == "https://app.example.test/downloads/updates/1.7.0/Wardrobe-Setup.exe"' \
  "${tmp}/latest.json" >/dev/null || fail "latest.json names the signed bundles"
[ "$(grep -n 'updates/1.7.0/Wardrobe.app.tar.gz' "${tmp}/calls" | cut -d: -f1)" -lt "$(grep -n 's3://web/downloads/latest.json' "${tmp}/calls" | cut -d: -f1)" ] \
  || fail "bundles go up before latest.json"

if publish SIZE=None; then fail "a file that is not in the bucket is never listed"; fi
rm -- "${tmp:?}/build/desktop-windows/Wardrobe-Setup.exe"
if publish OK=1; then fail "a missing installer stops the publish"; fi
[ ! -s "${tmp}/calls" ] || fail "nothing is uploaded when an installer is missing"

# The workflow: the job that runs npm and cargo can never get AWS credentials, and every action is pinned by commit.
workflow="${here}/../.github/workflows/desktop.yml"
build="$(awk '/^  [a-z_-]+:$/ { job = $1 } job == "build:"' "$workflow")"
[ -n "$build" ] || fail "the workflow has a build job"
! grep -qE 'id-token|configure-aws-credentials|AWS_DEPLOY_ROLE_ARN' <<<"$build" || fail "the build job has no AWS credentials"
! grep -E '^\s*(- )?uses:' "$workflow" | grep -qvE '@[0-9a-f]{40}( |$)' || fail "actions are pinned by commit"

[ "$failed" = 0 ] && echo "desktop publish: all passed"
exit "$failed"
