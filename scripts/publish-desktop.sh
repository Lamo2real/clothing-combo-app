#!/usr/bin/env bash
# Publishes the desktop installers under downloads/ of the web bucket, then writes downloads/manifest.json (what the
# web app offers) from what is really there.
#   BUILD_DIR  holds desktop-mac/ and desktop-windows/, as the build jobs made them: the installer and, when the update
#              key is set, update.bin with update.sig
#   WEB_BUCKET, DISTRIBUTION_ID, APP_URL  Terraform outputs
#   VERSION    the version just built (1.<run>.0)
# The update bundles go first and latest.json after them, so it never names a file that is not there yet.
set -euo pipefail
: "${BUILD_DIR:?}" "${WEB_BUCKET:?}" "${DISTRIBUTION_ID:?}" "${APP_URL:?}" "${VERSION:?}"
[[ "$VERSION" =~ ^1\.[0-9]+\.0$ ]] || { echo "publish-desktop: unexpected version ${VERSION}" >&2; exit 1; }

mac="${BUILD_DIR}/desktop-mac"
windows="${BUILD_DIR}/desktop-windows"
for f in "${mac}/Wardrobe.dmg" "${windows}/Wardrobe-Setup.exe"; do
  [ -s "$f" ] || { echo "publish-desktop: ${f##*/} is missing" >&2; exit 1; }
done

put() { # file key cache-control content-type [more]
  local file="$1" key="$2" cache="$3" type="$4"
  shift 4
  aws s3 cp "$file" "s3://${WEB_BUCKET}/${key}" --cache-control "$cache" --content-type "$type" --only-show-errors "$@"
}

tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT

signed=true
for d in "$mac" "$windows"; do
  [ -s "${d}/update.bin" ] && [ -s "${d}/update.sig" ] || signed=false
done
if [ "$signed" = true ]; then
  base="downloads/updates/${VERSION}"
  forever="public, max-age=31536000, immutable"
  put "${mac}/update.bin" "${base}/Wardrobe.app.tar.gz" "$forever" application/gzip
  put "${windows}/update.bin" "${base}/Wardrobe-Setup.exe" "$forever" application/vnd.microsoft.portable-executable
  jq -n --arg version "$VERSION" --arg base "${APP_URL%/}/${base}" \
    --rawfile mac "${mac}/update.sig" --rawfile windows "${windows}/update.sig" \
    '{version: $version, platforms: (
        (["darwin-universal", "darwin-aarch64", "darwin-x86_64"]
          | map({key: ., value: {url: ($base + "/Wardrobe.app.tar.gz"), signature: ($mac | rtrimstr("\n"))}}))
        + [{key: "windows-x86_64", value: {url: ($base + "/Wardrobe-Setup.exe"), signature: ($windows | rtrimstr("\n"))}}]
        | from_entries)}' >"${tmp}/latest.json"
fi

# Installers: kept briefly, and always saved as a file.
put "${mac}/Wardrobe.dmg" downloads/Wardrobe.dmg "public, max-age=300" application/x-apple-diskimage \
  --content-disposition 'attachment; filename="Wardrobe.dmg"'
put "${windows}/Wardrobe-Setup.exe" downloads/Wardrobe-Setup.exe "public, max-age=300" \
  application/vnd.microsoft.portable-executable --content-disposition 'attachment; filename="Wardrobe-Setup.exe"'
[ "$signed" = false ] || put "${tmp}/latest.json" downloads/latest.json no-store application/json

manifest="$(jq -n --arg version "$VERSION" '{version: $version, files: {}}')"
for entry in "mac downloads/Wardrobe.dmg" "windows downloads/Wardrobe-Setup.exe"; do
  read -r name key <<<"$entry"
  size="$(aws s3api head-object --bucket "$WEB_BUCKET" --key "$key" --query ContentLength --output text)"
  [[ "$size" =~ ^[1-9][0-9]*$ ]] || { echo "publish-desktop: ${key} is not in the bucket" >&2; exit 1; }
  manifest="$(jq --arg n "$name" --arg p "/${key}" --argjson s "$size" '.files[$n] = {path: $p, size: $s}' <<<"$manifest")"
done
printf '%s\n' "$manifest" >"${tmp}/manifest.json"
put "${tmp}/manifest.json" downloads/manifest.json no-store application/json

id="$(aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths '/downloads/*' --query Invalidation.Id --output text)"
aws cloudfront wait invalidation-completed --distribution-id "$DISTRIBUTION_ID" --id "$id"
echo "Published version ${VERSION}."
