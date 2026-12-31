#!/usr/bin/env bash
# The delete gate: stops the deploy before apply when the saved plan would delete or replace something that holds
# users' data or that the app cannot lose.
# Usage: check-plan-deletes.sh plan.json   (terraform show -json prod.tfplan > plan.json)
# Exit 0: nothing protected is deleted. 1: something is. 2: not a plan.
set -euo pipefail

plan="${1:-}"
if [ -z "$plan" ] || ! jq -e 'has("format_version")' "$plan" >/dev/null 2>&1; then
  echo "check-plan-deletes: give a Terraform plan in JSON." >&2
  exit 2
fi

# A replace is ["delete","create"] or ["create","delete"], so looking for "delete" covers it.
hits="$(jq -r '
  def protected:
    .type as $t
    | (["aws_dynamodb_table", "aws_cognito_user_pool", "aws_cognito_user_pool_client", "aws_s3_bucket",
        "aws_cloudfront_distribution", "aws_apigatewayv2_api", "random_id"] | index($t))
      or ($t == "aws_ssm_parameter" and .name != "app_origin");
  (.resource_changes // [])[]
  | select(.mode == "managed" and protected and (.change.actions | index("delete")))
  | "\(.address): \(.change.actions | join(" then "))"
' "$plan")"

if [ -z "$hits" ]; then
  echo "Delete gate: nothing protected is deleted or replaced."
  exit 0
fi

{
  echo "Delete gate: the deploy is stopped, nothing was changed. The plan would delete or replace:"
  echo "$hits"
  echo "Keep the resource (undo the rename or add a moved block), then push again."
} >&2
printf '## Delete gate stopped the deploy\n\n%s\n' "$hits" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 1
