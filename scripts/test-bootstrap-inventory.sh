#!/usr/bin/env bash
# bootstrap-inventory.sh against a stand-in for the AWS CLI. No AWS.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cat >"${work}/aws" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
args="$*"
# The stack is in eu-north-1: any other region holds nothing of ours or of the other apps.
case "$1" in
  apigatewayv2 | cognito-idp) [[ "$args" == *"--region eu-north-1"* ]] || { echo '{}'; exit 0; } ;;
esac
[ "${FAIL_ON:-none}" = "$2" ] && { echo "AccessDenied" >&2; exit 254; }
[ "${EMPTY:-0}" = 1 ] && [ "$1" != sts ] && { echo '{}'; exit 0; }
case "$1 $2" in
  "sts get-caller-identity") echo 123456789012 ;;
  "cloudfront list-distributions")
    if [[ "$args" != *"--marker"* ]]; then
      echo '{"DistributionList":{"NextMarker":"page2","Items":[{"Id":"EOWN","ARN":"arn:aws:cloudfront::123456789012:distribution/EOWN"}]}}'
    else
      echo '{"DistributionList":{"Items":[{"Id":"EOTHER","ARN":"arn:aws:cloudfront::123456789012:distribution/EOTHER"},{"Id":"EBARE","ARN":"arn:aws:cloudfront::123456789012:distribution/EBARE"}]}}'
    fi ;;
  "cloudfront list-tags-for-resource")
    case "$args" in
      *distribution/EOWN*) echo '{"Tags":{"Items":[{"Key":"Project","Value":"wardrobe"}]}}' ;;
      *distribution/EOTHER*) echo '{"Tags":{"Items":[{"Key":"Project","Value":"otherapp"}]}}' ;;
      *) echo '{"Tags":{}}' ;;
    esac ;;
  "cloudfront list-origin-access-controls")
    echo '{"OriginAccessControlList":{"Items":[{"Id":"OACOWN","Name":"wardrobe-prod-s3"},{"Id":"OACOTHER","Name":"otherapp s3 access"}]}}' ;;
  "cloudfront list-response-headers-policies")
    if [[ "$args" != *"--marker"* ]]; then
      echo '{"ResponseHeadersPolicyList":{"NextMarker":"page2","Items":[{"ResponseHeadersPolicy":{"Id":"rhp-own","ResponseHeadersPolicyConfig":{"Name":"wardrobe-prod-app-headers"}}}]}}'
    else
      echo '{"ResponseHeadersPolicyList":{"Items":[{"ResponseHeadersPolicy":{"Id":"rhp-other","ResponseHeadersPolicyConfig":{"Name":"otherapp-headers"}}}]}}'
    fi ;;
  "apigatewayv2 get-apis")
    echo '{"Items":[{"ApiId":"apiown","Name":"wardrobe-prod-http"},{"ApiId":"apiother","Name":"otherapp-http"}]}' ;;
  # As the CLI does with --max-results: one page, and the caller has to pass the token back.
  "cognito-idp list-user-pools")
    if [[ "$args" != *"--next-token page2"* ]]; then
      echo '{"NextToken":"page2","UserPools":[{"Id":"eu-north-1_OWN"}]}'
    else
      echo '{"UserPools":[{"Id":"eu-north-1_OTHER"}]}'
    fi ;;
  "cognito-idp describe-user-pool")
    case "$args" in
      *_OWN*) echo '{"UserPool":{"UserPoolTags":{"Project":"wardrobe"}}}' ;;
      *) echo '{"UserPool":{}}' ;;
    esac ;;
  *) echo "unexpected call: $args" >&2; exit 2 ;;
esac
STUB
chmod +x "${work}/aws"

fail() { echo "FAIL: $1"; exit 1; }
run() { PATH="${work}:${PATH}" AWS_REGION=eu-north-1 bash "${root}/scripts/bootstrap-inventory.sh" 2>"${work}/err"; }

out="$(run)" || fail "the inventory failed: $(cat "${work}/err")"
jq -e '.own_resources == {
  distribution_ids: ["EOWN"], api_ids: ["apiown"], origin_access_control_ids: ["OACOWN"], response_headers_policy_ids: ["rhp-own"]
}' <<<"$out" >/dev/null || fail "own resources: $out"
jq -e '.protected_resource_arns == [
  "arn:aws:cloudfront::123456789012:distribution/EOTHER",
  "arn:aws:cloudfront::123456789012:distribution/EBARE",
  "arn:aws:cloudfront::123456789012:origin-access-control/OACOTHER",
  "arn:aws:cloudfront::123456789012:response-headers-policy/rhp-other",
  "arn:aws:apigateway:eu-north-1::/apis/apiother",
  "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_OTHER"
]' <<<"$out" >/dev/null || fail "other apps' resources, from every page: $out"

out="$(EMPTY=1 run)" || fail "an account with nothing in it: $(cat "${work}/err")"
jq -e '.protected_resource_arns == [] and ([.own_resources[] | length] | add) == 0' <<<"$out" >/dev/null || fail "empty lists: $out"

# A shell set up for another region must not empty the lists of this stack's region.
there="$(run)"
elsewhere="$(PATH="${work}:${PATH}" AWS_REGION=eu-west-1 bash "${root}/scripts/bootstrap-inventory.sh" 2>"${work}/err")" ||
  fail "the inventory failed from another region: $(cat "${work}/err")"
[ "$elsewhere" = "$there" ] || fail "AWS_REGION changed the inventory: $elsewhere"
grep -A2 '^variable "region"' "${root}/infra/bootstrap/variables.tf" | grep -q '"eu-north-1"' ||
  fail "the inventory and the bootstrap must use the same region"

# A list that cannot be read must stop the script, not shorten the denies.
for call in list-distributions list-tags-for-resource list-origin-access-controls list-response-headers-policies get-apis list-user-pools describe-user-pool; do
  if out="$(FAIL_ON="$call" run)"; then fail "a failed ${call} was ignored"; fi
  [ -z "$out" ] || fail "a failed ${call} still printed variables"
done

# The file the doc names must never reach git: it holds the account id.
git -C "$root" check-ignore -q infra/bootstrap/inventory.auto.tfvars.json || fail "the inventory file is not ignored by git"
echo "bootstrap-inventory: sorts own from other apps' resources, over every page, and stops on any failed call"
