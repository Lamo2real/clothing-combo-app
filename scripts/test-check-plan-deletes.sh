#!/usr/bin/env bash
# Tests check-plan-deletes.sh on small hand-made plans.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0

plan() { # type name actions-json
  printf '{"format_version":"1.2","resource_changes":[{"mode":"managed","address":"module.x.%s.%s","type":"%s","name":"%s","change":{"actions":%s}}]}' \
    "$1" "$2" "$1" "$2" "$3" >"${tmp}/plan.json"
}
expect() { # wanted exit code, label
  local got=0
  bash "${here}/check-plan-deletes.sh" "${tmp}/plan.json" >/dev/null 2>&1 || got=$?
  [ "$got" = "$1" ] || { echo "FAIL ${2}: exit ${got}, expected ${1}"; failed=1; }
}

for type in aws_dynamodb_table aws_cognito_user_pool aws_cognito_user_pool_client aws_s3_bucket \
  aws_cloudfront_distribution aws_apigatewayv2_api random_id; do
  plan "$type" this '["delete"]'
  expect 1 "delete ${type}"
  plan "$type" this '["delete","create"]'
  expect 1 "replace ${type}"
  plan "$type" this '["create","delete"]'
  expect 1 "create before delete ${type}"
  plan "$type" this '["update"]'
  expect 0 "update ${type}"
done
plan aws_ssm_parameter signing_private '["delete"]'
expect 1 "delete the signing key"
plan aws_ssm_parameter app_origin '["delete","create"]'
expect 0 "replace the app address parameter"
plan aws_lambda_function this '["delete","create"]'
expect 0 "replace a function"
echo 'not json' >"${tmp}/plan.json"
expect 2 "not a plan"

[ "$failed" = 0 ] && echo "check-plan-deletes: all passed"
exit "$failed"
