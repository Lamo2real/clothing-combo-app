#!/usr/bin/env bash
# Uploads the built app and refreshes CloudFront.
#   WEB_BUCKET, DISTRIBUTION_ID  Terraform outputs
#   DIST_DIR                     optional, default <repo>/web/dist (with config.json already written)
# Cache headers: assets/ is content-hashed, immutable; index.html, sw.js and the manifest are revalidated every
# time; config.json is never stored; other files (icons) an hour. New files go up before the pages that name them.
# assets/ is never deleted: an open tab still loads the old release's chunks. downloads/ is never deleted either.
set -euo pipefail
: "${WEB_BUCKET:?WEB_BUCKET must be set}" "${DISTRIBUTION_ID:?DISTRIBUTION_ID must be set}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="${DIST_DIR:-${ROOT}/web/dist}"
DEST="s3://${WEB_BUCKET}"

for f in index.html config.json sw.js manifest.webmanifest; do
  [ -f "${DIST_DIR}/${f}" ] || { echo "upload-web: ${f} is missing from the build" >&2; exit 1; }
done

# downloads/ belongs to the desktop workflow (publish-desktop.sh): it is never touched here.
keep=(--exclude "assets/*" --exclude "downloads/*" --exclude index.html --exclude sw.js --exclude manifest.webmanifest --exclude config.json)
short="public, max-age=3600"

if [ -d "${DIST_DIR}/assets" ]; then
  aws s3 sync "${DIST_DIR}/assets" "${DEST}/assets" --cache-control "public, max-age=31536000, immutable" --only-show-errors
fi
aws s3 sync "$DIST_DIR" "$DEST" "${keep[@]}" --cache-control "$short" --only-show-errors
aws s3 cp "${DIST_DIR}/config.json" "${DEST}/config.json" --cache-control "no-store" --only-show-errors
aws s3 cp "${DIST_DIR}/manifest.webmanifest" "${DEST}/manifest.webmanifest" --cache-control "no-cache" \
  --content-type "application/manifest+json" --only-show-errors
aws s3 cp "${DIST_DIR}/sw.js" "${DEST}/sw.js" --cache-control "no-cache" --only-show-errors
aws s3 cp "${DIST_DIR}/index.html" "${DEST}/index.html" --cache-control "no-cache" --only-show-errors
# Last, remove files the new release no longer has.
aws s3 sync "$DIST_DIR" "$DEST" "${keep[@]}" --cache-control "$short" --delete --only-show-errors

id="$(aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths '/*' --query Invalidation.Id --output text)"
aws cloudfront wait invalidation-completed --distribution-id "$DISTRIBUTION_ID" --id "$id"
