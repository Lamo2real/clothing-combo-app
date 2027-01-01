#!/usr/bin/env bash
# A permission in a function's role that the boundary does not allow is silently denied in AWS, and no mock plan
# shows it. Every action the modules grant must appear in infra/bootstrap/boundary.tf.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pattern='"(logs|dynamodb|s3|sqs|lambda|ssm|cognito-idp|bedrock):[A-Z][A-Za-z]+"'
allowed="$(grep -oE "$pattern" "${root}/infra/bootstrap/boundary.tf" | sort -u)"
modules="${root}/infra/modules"
# A name followed by "=" is a condition key, not an action.
granted="$(grep -ohE "$pattern( *=)?" "${modules}/function/main.tf" "${modules}/signup/main.tf" "${modules}/api/main.tf" \
  "${modules}/pipeline/main.tf" "${modules}/account/main.tf" "${modules}/admin/main.tf" | grep -v "=" | sort -u)"
failed=0
count=0
while read -r action; do
  count=$((count + 1))
  grep -qxF "$action" <<<"$allowed" || { echo "FAIL: ${action} is not in the boundary"; failed=1; }
done <<<"$granted"

[ "$count" -gt 10 ] || { echo "FAIL: found only ${count} actions; the pattern is broken"; failed=1; }
[ "$failed" = 0 ] && echo "boundary: covers all ${count} actions the functions are granted"
exit "$failed"
