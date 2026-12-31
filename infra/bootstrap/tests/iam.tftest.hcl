# The two states of the deploy role that scripts/check-iam-policies.sh evaluates: before this stack exists, and after
# the inventory has found it. Both deny the same other apps' resources. All ids here are made up.
mock_provider "aws" {
  override_during = plan

  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
  mock_resource "aws_iam_policy" {
    defaults = { arn = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::wardrobe-prod-tfstate-0a1b2c3d" }
  }
}

mock_provider "random" {
  override_during = plan

  mock_resource "random_id" {
    defaults = { hex = "0a1b2c3d" }
  }
}

variables {
  github_repository               = "example/app"
  github_immutable_subject_prefix = "repo:example@1/app@2"
  protected_resource_arns = [
    "arn:aws:apigateway:eu-north-1::/apis/listedapi1",
    "arn:aws:cloudfront::123456789012:distribution/ELISTEDDIST01",
    "arn:aws:cloudfront::123456789012:origin-access-control/ELISTEDOAC001",
    "arn:aws:cloudfront::123456789012:response-headers-policy/22222222-2222-2222-2222-222222222222",
    "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_LISTED001",
  ]
}

run "first_deploy" {
  command = plan

  variables {
    own_resources = { distribution_ids = [], api_ids = [], origin_access_control_ids = [], response_headers_policy_ids = [] }
  }
}

run "steady_state" {
  command = plan

  variables {
    own_resources = {
      distribution_ids            = ["EOWNDISTRIB01"]
      api_ids                     = ["ownapi1234"]
      origin_access_control_ids   = ["EOWNACCESS001"]
      response_headers_policy_ids = ["11111111-1111-1111-1111-111111111111"]
    }
  }
}
