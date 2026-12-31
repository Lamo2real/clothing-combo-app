#!/usr/bin/env bash
# Tests preflight.sh: it ends green either way and only enables the deploy when all three settings are there.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r -- "${tmp:?}"' EXIT
failed=0

run() { # role bucket boundary
  : >"${tmp}/out"
  : >"${tmp}/summary"
  ROLE="$1" STATE_BUCKET="$2" BOUNDARY="$3" GITHUB_OUTPUT="${tmp}/out" GITHUB_STEP_SUMMARY="${tmp}/summary" \
    bash "${here}/preflight.sh" >"${tmp}/log"
}

run a b c
grep -qx 'enabled=true' "${tmp}/out" || { echo "FAIL: all set should enable"; failed=1; }
run "" b c
grep -qx 'enabled=false' "${tmp}/out" || { echo "FAIL: a missing role should skip"; failed=1; }
grep -q 'AWS_DEPLOY_ROLE_ARN' "${tmp}/summary" || { echo "FAIL: the summary names what is missing"; failed=1; }
run "" "" ""
grep -q '::notice title=Deploy skipped::.*secret AWS_DEPLOY_ROLE_ARN, variable TF_STATE_BUCKET, secret ROLE_BOUNDARY_ARN ' "${tmp}/log" ||
  { echo "FAIL: the notice names all, and says which are secrets"; failed=1; }

# The logs are public and a step header prints what the step is given. Only secrets are masked there.
for file in "${here}"/../.github/workflows/*.yml; do
  if grep -nE 'vars\.[A-Z0-9_]*_ARN' "$file"; then echo "FAIL: an ARN, which holds the account id, comes from a variable"; failed=1; fi
done
for name in AWS_DEPLOY_ROLE_ARN ROLE_BOUNDARY_ARN; do
  grep -q "secrets\.${name} }}" "${here}/../.github/workflows/deploy.yml" || { echo "FAIL: deploy.yml does not read the secret ${name}"; failed=1; }
done

# The bootstrap tells the owner where each output goes. It has to be where deploy.yml reads it.
outputs=0
while read -r name kind; do
  outputs=$((outputs + 1))
  case "$kind" in secret) context=secrets ;; variable) context=vars ;; *) context=unmarked ;; esac
  setting="$(printf '%s' "$name" | tr '[:lower:]' '[:upper:]')"
  grep -q "${context}\.${setting} }}" "${here}/../.github/workflows/deploy.yml" ||
    { echo "FAIL: outputs.tf must end ${name} with '# secret' or '# variable', as deploy.yml reads ${setting}"; failed=1; }
done < <(sed -nE 's/^output "([a-z0-9_]+)"[^#]*(# *([a-z]+))?.*/\1 \3/p' "${here}/../infra/bootstrap/outputs.tf")
[ "$outputs" -gt 0 ] || { echo "FAIL: no bootstrap outputs found"; failed=1; }

[ "$failed" = 0 ] && echo "preflight: all passed"
exit "$failed"
