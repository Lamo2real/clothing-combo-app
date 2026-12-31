#!/usr/bin/env bash
# Run by the owner, with their own admin credentials, before every `terraform apply` of infra/bootstrap
# (docs/DEPLOYMENT.md). Read-only. Lists what the deploy role must be denied (other apps' resources that IAM cannot tell
# apart by name) and the ids of this stack's own, and prints them as Terraform variables:
#
#   bash scripts/bootstrap-inventory.sh > infra/bootstrap/inventory.auto.tfvars.json
#
# The file holds the account id and other apps' ids: git ignores it, keep it that way. Any failed call stops the
# script, so a list is never silently short.
set -euo pipefail
# Not from the shell: the stack and the bootstrap's denies are in this region (var.region of infra/bootstrap).
region="eu-north-1"
prefix="wardrobe-prod-"

call() { aws "$@" --output json; }

# Every page of a CloudFront list, one item per line. $1 the key the answer is wrapped in, then the command.
# "|| return": inside $( ), bash does not stop at a failed command by itself.
cloudfront_list() {
  local key="$1" marker="" page
  shift
  while :; do
    page="$(call cloudfront "$@" --no-paginate ${marker:+--marker "$marker"})" || return 1
    jq -c --arg k "$key" '.[$k].Items // [] | .[]' <<<"$page" || return 1
    marker="$(jq -r --arg k "$key" '.[$k].NextMarker // ""' <<<"$page")" || return 1
    [ -n "$marker" ] || break
  done
}

account="$(aws sts get-caller-identity --query Account --output text)"
[[ "$account" =~ ^[0-9]{12}$ ]] || { echo "Could not read the account id." >&2; exit 1; }

protected=()
own_distributions=()
own_apis=()
own_access_controls=()
own_header_policies=()

# Distributions: ours carry the tag Project=wardrobe.
list="$(cloudfront_list DistributionList list-distributions)"
rows="$(jq -r '"\(.ARN) \(.Id)"' <<<"$list")"
while read -r arn id; do
  [ -n "$arn" ] || continue
  tags="$(call cloudfront list-tags-for-resource --resource "$arn")"
  if jq -e 'any(.Tags.Items[]?; .Key == "Project" and .Value == "wardrobe")' <<<"$tags" >/dev/null; then
    own_distributions+=("$id")
  else
    protected+=("$arn")
  fi
done <<<"$rows"

# Origin access controls and custom response headers policies: ours are named wardrobe-prod-*.
list="$(cloudfront_list OriginAccessControlList list-origin-access-controls)"
rows="$(jq -r '"\(.Id) \(.Name)"' <<<"$list")"
while read -r id name; do
  [ -n "$id" ] || continue
  if [[ "$name" == "$prefix"* ]]; then
    own_access_controls+=("$id")
  else
    protected+=("arn:aws:cloudfront::${account}:origin-access-control/${id}")
  fi
done <<<"$rows"

list="$(cloudfront_list ResponseHeadersPolicyList list-response-headers-policies --type custom)"
rows="$(jq -r '.ResponseHeadersPolicy | "\(.Id) \(.ResponseHeadersPolicyConfig.Name)"' <<<"$list")"
while read -r id name; do
  [ -n "$id" ] || continue
  if [[ "$name" == "$prefix"* ]]; then
    own_header_policies+=("$id")
  else
    protected+=("arn:aws:cloudfront::${account}:response-headers-policy/${id}")
  fi
done <<<"$rows"

# HTTP APIs of this region (the CLI follows the pages).
list="$(call apigatewayv2 get-apis --region "$region")"
rows="$(jq -r '.Items[]? | "\(.ApiId) \(.Name)"' <<<"$list")"
while read -r id name; do
  [ -n "$id" ] || continue
  if [[ "$name" == "$prefix"* ]]; then
    own_apis+=("$id")
  else
    protected+=("arn:aws:apigateway:${region}::/apis/${id}")
  fi
done <<<"$rows"

# User pools of this region: ours carry the tag. The deploy role needs no id of ours, the tag is enough.
# The CLI requires --max-results here, and giving it stops the CLI following the pages.
rows="" token=""
while :; do
  page="$(call cognito-idp list-user-pools --max-results 60 ${token:+--next-token "$token"} --region "$region")"
  ids="$(jq -r '.UserPools[]?.Id' <<<"$page")"
  rows+="${ids}"$'\n'
  token="$(jq -r '.NextToken // ""' <<<"$page")"
  [ -n "$token" ] || break
done
while read -r id; do
  [ -n "$id" ] || continue
  pool="$(call cognito-idp describe-user-pool --user-pool-id "$id" --region "$region")"
  if ! jq -e '.UserPool.UserPoolTags.Project == "wardrobe"' <<<"$pool" >/dev/null; then
    protected+=("arn:aws:cognito-idp:${region}:${account}:userpool/${id}")
  fi
done <<<"$rows"

# "${a[@]+...}": an empty array is not an unbound variable in the bash that macOS ships.
array() { jq -cn '$ARGS.positional' --args -- "$@"; }
jq -n \
  --argjson protected "$(array ${protected[@]+"${protected[@]}"})" \
  --argjson distributions "$(array ${own_distributions[@]+"${own_distributions[@]}"})" \
  --argjson apis "$(array ${own_apis[@]+"${own_apis[@]}"})" \
  --argjson controls "$(array ${own_access_controls[@]+"${own_access_controls[@]}"})" \
  --argjson policies "$(array ${own_header_policies[@]+"${own_header_policies[@]}"})" \
  '{
    protected_resource_arns: $protected,
    own_resources: {
      distribution_ids: $distributions,
      api_ids: $apis,
      origin_access_control_ids: $controls,
      response_headers_policy_ids: $policies
    }
  }'

{
  echo "Other apps' resources to deny: ${#protected[@]}."
  echo "This stack's own: ${#own_distributions[@]} distribution, ${#own_apis[@]} API, ${#own_access_controls[@]} access control, ${#own_header_policies[@]} header policies."
} >&2
