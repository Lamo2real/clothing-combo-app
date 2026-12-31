#!/usr/bin/env bash
# Confirms that the private key the API signs image cookies with belongs to the public key CloudFront checks them
# against (the halves are written separately, infra/modules/frontend). Prints neither key.
#   PRIVATE_PARAM  SSM parameter name of the private key (Terraform output)
#   KEY_PAIR_ID    CloudFront public key id (Terraform output)
set -euo pipefail
: "${PRIVATE_PARAM:?PRIVATE_PARAM must be set}" "${KEY_PAIR_ID:?KEY_PAIR_ID must be set}"

checked="$(aws cloudfront get-public-key --id "$KEY_PAIR_ID" --query PublicKey.PublicKeyConfig.EncodedKey --output text)"
derived="$(aws ssm get-parameter --name "$PRIVATE_PARAM" --with-decryption --query Parameter.Value --output text | openssl pkey -pubout)"

if [ "$checked" != "$derived" ]; then
  echo "::error title=Signing key::CloudFront's public key does not match the private image signing key. See docs/DEPLOYMENT.md, 'If the signing key halves differ'." >&2
  exit 1
fi
echo "The image signing key halves match."
