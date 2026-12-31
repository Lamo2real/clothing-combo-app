# The cut function: wardrobe-prod-cut, arm64 (docs/CONTRACTS.md section 4.3). Build context is api/, because the
# function shares wardrobe_api with the zip:
#
#   docker buildx build --platform linux/arm64 --provenance=false -f api/cut/Dockerfile -t "$REPO_URL:$IMAGE_TAG" --push api
#
# MODEL_SHA256 is cutModel.sha256 in config/models.json, repeated here because the build context does not reach that
# file and because the image tag is a hash of api/ only: a new model has to change this file, so it gets a new tag.
# A test keeps the two equal. The hash is the file's SHA-256 as the model page shows it at the pinned revision. For a
# new model, change MODEL_URL and MODEL_SHA256 here and the revision and sha256 in config/models.json.
#
# --provenance=false keeps a single image manifest, which Lambda accepts.

FROM public.ecr.aws/lambda/python:3.13-arm64 AS weights
ARG MODEL_URL=https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model.onnx
ARG MODEL_SHA256=5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333
COPY cut/fetch_weights.py /tmp/fetch_weights.py
RUN python /tmp/fetch_weights.py "$MODEL_URL" "$MODEL_SHA256" /opt/model/model.onnx

FROM public.ecr.aws/lambda/python:3.13-arm64
COPY cut/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --require-hashes --only-binary=:all: -r /tmp/requirements.txt --target "${LAMBDA_TASK_ROOT}"
COPY --from=weights /opt/model /opt/model
COPY src/wardrobe_api ${LAMBDA_TASK_ROOT}/wardrobe_api
COPY cut/src/wardrobe_cut ${LAMBDA_TASK_ROOT}/wardrobe_cut
CMD ["wardrobe_cut.handler.handler"]
