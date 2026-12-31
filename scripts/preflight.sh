#!/usr/bin/env bash
# deploy.yml's first step: deploy only when the repository settings exist. Without them the run ends green with a
# notice that says what is missing. Writes enabled=true|false to $GITHUB_OUTPUT.
#   ROLE, BOUNDARY  the secrets AWS_DEPLOY_ROLE_ARN, ROLE_BOUNDARY_ARN
#   STATE_BUCKET    the variable TF_STATE_BUCKET
set -euo pipefail

missing=()
[ -n "${ROLE:-}" ] || missing+=("secret AWS_DEPLOY_ROLE_ARN")
[ -n "${STATE_BUCKET:-}" ] || missing+=("variable TF_STATE_BUCKET")
[ -n "${BOUNDARY:-}" ] || missing+=("secret ROLE_BOUNDARY_ARN")

if [ "${#missing[@]}" -eq 0 ]; then
  echo "enabled=true" >>"${GITHUB_OUTPUT:-/dev/stdout}"
  exit 0
fi

list="$(printf '%s, ' "${missing[@]}")"
message="Deploy skipped. Set these in the repository: ${list%, } (docs/DEPLOYMENT.md), then run this workflow again."
echo "::notice title=Deploy skipped::${message}"
printf '## Deploy skipped\n\n%s\n' "$message" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "enabled=false" >>"${GITHUB_OUTPUT:-/dev/stdout}"
