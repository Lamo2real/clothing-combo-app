#!/usr/bin/env bash
# push-image.sh with stand-ins for docker and the AWS CLI: the model checksum of config/models.json reaches the
# build, a bad one stops it, and the deploy tag changes with that file.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The stand-in reads the password on login, as docker does: an unread pipe can fail the aws stand-in (SIGPIPE).
# shellcheck disable=SC2016 # "$1" is for the stand-in, not for this script
printf '#!/usr/bin/env bash\necho "$*" >>"%s/docker.log"\n[ "$1" != login ] || cat >/dev/null\n' "$work" >"${work}/docker"
# The password comes late, so a login that does not wait for it fails every time, not now and then.
# shellcheck disable=SC2016 # "$2" is for the stand-in, not for this script
printf '#!/usr/bin/env bash\ncase "$2" in describe-images) exit 254 ;; get-login-password) sleep 0.2; echo token ;; esac\n' >"${work}/aws"
chmod +x "${work}/docker" "${work}/aws"

fail() { echo "FAIL: $1"; exit 1; }
run() { : >"${work}/docker.log"; PATH="${work}:${PATH}" IMAGE_TAG=cut-test AWS_REGION=eu-north-1 bash "${root}/scripts/push-image.sh" >/dev/null 2>&1; }

sha="$(jq -er '.cutModel.sha256' "${root}/config/models.json")"
run || fail "the build did not run with the repository's config/models.json"
grep -q -- "--build-arg MODEL_SHA256=${sha} " "${work}/docker.log" || fail "the checksum is not passed to the build"

REPO_URL=123456789012.dkr.ecr.eu-north-1.amazonaws.com/wardrobe-prod-cut run || fail "the push failed"
grep -q -- "--build-arg MODEL_SHA256=${sha} .*--push" "${work}/docker.log" || fail "the checksum is not passed to the pushed build"

for bad in '{}' '{"cutModel":{"sha256":"REPLACE_WITH_SHA256_OF_MODEL_ONNX"}}' 'not json'; do
  echo "$bad" >"${work}/models.json"
  if MODELS_FILE="${work}/models.json" run; then fail "built with ${bad}"; fi
  [ ! -s "${work}/docker.log" ] || fail "docker ran with ${bad}"
done

grep -q "hashFiles('api/cut/\*\*', 'api/src/\*\*', 'config/models.json')" "${root}/.github/workflows/deploy.yml" ||
  fail "the deploy's image tag does not cover config/models.json"
echo "push-image: passes the model checksum, refuses a bad one, and the tag covers config/models.json"
