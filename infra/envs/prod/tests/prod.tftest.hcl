# The whole stack planned at once with mock providers: it catches broken wiring and cycles between the modules.
mock_provider "aws" {
  override_during = plan

  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_ssm_parameter" {
    defaults = { value = "-----BEGIN PUBLIC KEY-----\nTEST\n-----END PUBLIC KEY-----\n" }
  }
  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-prod-fn" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-prod-fn-role" }
  }
  mock_resource "aws_lambda_function" {
    defaults = {
      arn        = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-prod-fn"
      invoke_arn = "arn:aws:apigateway:eu-north-1:lambda:path/2015-03-31/functions/arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-prod-fn/invocations"
    }
  }
  mock_resource "aws_sqs_queue" {
    defaults = { arn = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-prod-queue", url = "https://sqs.test/queue" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::wardrobe-prod-bucket" }
  }
  mock_resource "aws_dynamodb_table" {
    defaults = { arn = "arn:aws:dynamodb:eu-north-1:123456789012:table/wardrobe-prod-data" }
  }
  mock_resource "aws_cognito_user_pool" {
    defaults = { arn = "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_TEST", id = "eu-north-1_TEST" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = { domain_name = "test.cloudfront.net", arn = "arn:aws:cloudfront::123456789012:distribution/TEST" }
  }
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/wardrobe-prod-spa-rewrite" }
  }
  mock_resource "aws_cloudfront_public_key" {
    defaults = { id = "KTEST" }
  }
  mock_resource "aws_cloudfront_key_group" {
    defaults = { id = "GROUP" }
  }
  mock_resource "aws_cloudfront_origin_access_control" {
    defaults = { id = "OAC" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:eu-north-1:123456789012:wardrobe-prod-alarms" }
  }
  mock_resource "aws_apigatewayv2_api" {
    defaults = { id = "test", api_endpoint = "https://test.execute-api.eu-north-1.amazonaws.com", execution_arn = "arn:aws:execute-api:eu-north-1:123456789012:test" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { repository_url = "123456789012.dkr.ecr.eu-north-1.amazonaws.com/wardrobe-prod-cut" }
  }
}

mock_provider "aws" {
  alias           = "untagged"
  override_during = plan

  mock_resource "aws_apigatewayv2_api" {
    defaults = { id = "test", api_endpoint = "https://test.execute-api.eu-north-1.amazonaws.com", execution_arn = "arn:aws:execute-api:eu-north-1:123456789012:test" }
  }
}

mock_provider "random" {
  override_during = plan

  mock_resource "random_id" {
    defaults = { hex = "0a1b2c3d" }
  }
}

variables {
  role_boundary_arn = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  lambda_zip_path   = "main.tf"
  cut_image_tag     = "cut-test"
  app_version       = "test"
}

run "whole_stack" {
  command = plan

  assert {
    condition     = output.app_url == "https://test.cloudfront.net" && output.web_bucket == "wardrobe-prod-web-0a1b2c3d"
    error_message = "The stack wires up and names its resources wardrobe-prod."
  }
}

run "boundary_is_required" {
  command = plan

  variables {
    role_boundary_arn = ""
  }

  expect_failures = [var.role_boundary_arn]
}
