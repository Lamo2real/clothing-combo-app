#!/usr/bin/env bash
# Plans the bootstrap with mock providers and evaluates the deploy role's statements, and the boundary's, against
# other apps' resources (scripts/iam-policy-cases.py). Offline; needs `terraform init -backend=false` in
# infra/bootstrap once.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
plan="$(mktemp)"
trap 'rm -f "$plan"' EXIT
terraform -chdir="${root}/infra/bootstrap" test -json -verbose -filter=tests/iam.tftest.hcl >"$plan" ||
  { grep '"level":"error"' "$plan" >&2 || cat "$plan" >&2; exit 1; }
python3 -I "${root}/scripts/iam-policy-cases.py" "$plan"
