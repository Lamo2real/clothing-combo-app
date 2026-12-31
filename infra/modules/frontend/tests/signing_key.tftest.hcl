# The deploy role can never change the key group (infra/bootstrap), so a change to the stored public key's parameter
# that leaves the key as it is, such as a new tag, must not put a new public key in the plan. The mock provider replaces
# nothing, so another name is such an in-place update here.
mock_provider "aws" {
  mock_data "aws_ssm_parameter" {
    defaults = { value = "-----BEGIN PUBLIC KEY-----\nTEST\n-----END PUBLIC KEY-----\n" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = { domain_name = "test.cloudfront.net", arn = "arn:aws:cloudfront::123456789012:distribution/TEST" }
  }
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/wardrobe-test-spa-rewrite" }
  }
}

variables {
  name              = "wardrobe-test"
  region            = "eu-north-1"
  web_domain_name   = "web.s3.eu-north-1.amazonaws.com"
  media_domain_name = "media.s3.eu-north-1.amazonaws.com"
  media_bucket      = "wardrobe-test-media"
  api_endpoint      = "https://test.execute-api.eu-north-1.amazonaws.com"
}

run "deployed" {
  command = apply
}

run "a_changed_parameter_keeps_the_public_key" {
  command = plan

  variables {
    name = "wardrobe-other"
  }

  assert {
    condition     = aws_cloudfront_public_key.signing.encoded_key == "-----BEGIN PUBLIC KEY-----\nTEST\n-----END PUBLIC KEY-----\n"
    error_message = "The public key is read during the plan, not deferred to the apply."
  }
}
