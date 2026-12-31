#!/usr/bin/env bash
# Builds the cut-out image for arm64 and pushes it. Run by deploy.yml before the plan, and by Terraform during the
# apply (modules/pipeline) once the repository exists. A tag already in the repository is left alone.
#   IMAGE_TAG    tag, derived from the image's sources
#   AWS_REGION   region of the repository
#   REPO_URL     optional: empty only builds (a first deploy, before the repository exists)
#   CONTEXT_DIR  optional, default <repo>/api
#   DOCKERFILE   optional, default <repo>/api/cut/Dockerfile
#   MODELS_FILE  optional, default <repo>/config/models.json; its cutModel.sha256 is what the build checks the
#                downloaded model against
set -euo pipefail
: "${IMAGE_TAG:?IMAGE_TAG must be set}" "${AWS_REGION:?AWS_REGION must be set}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTEXT_DIR="${CONTEXT_DIR:-${ROOT}/api}"
DOCKERFILE="${DOCKERFILE:-${ROOT}/api/cut/Dockerfile}"
REPO_URL="${REPO_URL:-}"
MODELS_FILE="${MODELS_FILE:-${ROOT}/config/models.json}"
MODEL_SHA256="$(jq -er '.cutModel.sha256' "$MODELS_FILE")" || { echo "No cutModel.sha256 in ${MODELS_FILE}." >&2; exit 1; }
[[ "$MODEL_SHA256" =~ ^[0-9a-f]{64}$ ]] || { echo "cutModel.sha256 in ${MODELS_FILE} is not a SHA-256." >&2; exit 1; }
# Lambda wants a single-platform image manifest, hence no provenance attestation.
build=(docker buildx build --platform linux/arm64 --provenance=false -f "$DOCKERFILE" --build-arg "MODEL_SHA256=${MODEL_SHA256}")

if [ -z "$REPO_URL" ]; then
  "${build[@]}" -t "wardrobe-prod-cut:${IMAGE_TAG}" --load "$CONTEXT_DIR"
  echo "Built wardrobe-prod-cut:${IMAGE_TAG}; the apply pushes it."
  exit 0
fi

if aws ecr describe-images --region "$AWS_REGION" --repository-name "${REPO_URL#*/}" \
  --image-ids "imageTag=${IMAGE_TAG}" >/dev/null 2>&1; then
  echo "Image ${IMAGE_TAG} is already in the repository."
  exit 0
fi

aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "${REPO_URL%%/*}"
"${build[@]}" -t "${REPO_URL}:${IMAGE_TAG}" --push "$CONTEXT_DIR"
echo "Pushed ${IMAGE_TAG}."
