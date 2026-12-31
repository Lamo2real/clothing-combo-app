#!/usr/bin/env bash
# Writes config.json (RuntimeConfig in web/src/shared/api.ts) from Terraform's outputs. Nothing secret.
#   TF_OUTPUTS_FILE  terraform output -json
#   DIST_DIR         optional, default <repo>/web/dist
set -euo pipefail
: "${TF_OUTPUTS_FILE:?TF_OUTPUTS_FILE must be set}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="${DIST_DIR:-${ROOT}/web/dist}"

jq -e '{region: .region.value, userPoolId: .user_pool_id.value, userPoolClientId: .user_pool_client_id.value}
  | if all(.[]; type == "string" and length > 0) then . else error("a Terraform output is missing") end' \
  "$TF_OUTPUTS_FILE" >"${DIST_DIR}/config.json"
