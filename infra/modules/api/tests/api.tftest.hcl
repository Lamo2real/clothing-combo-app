mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-api" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-test-api-role" }
  }
  mock_resource "aws_lambda_function" {
    defaults = {
      arn        = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-api"
      invoke_arn = "arn:aws:apigateway:eu-north-1:lambda:path/2015-03-31/functions/arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-api/invocations"
    }
  }
}

variables {
  name                      = "wardrobe-test"
  lambda_zip_path           = "main.tf"
  boundary_arn              = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  app_version               = "test"
  app_origin                = "https://app.example.test"
  table_name                = "wardrobe-test-data"
  table_arn                 = "arn:aws:dynamodb:eu-north-1:123456789012:table/wardrobe-test-data"
  media_bucket              = "wardrobe-test-media"
  media_bucket_arn          = "arn:aws:s3:::wardrobe-test-media"
  user_pool_id              = "eu-north-1_TEST"
  user_pool_arn             = "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_TEST"
  jwt_issuer                = "https://cognito-idp.eu-north-1.amazonaws.com/eu-north-1_TEST"
  jwt_audience              = "client"
  account_function_name     = "wardrobe-test-account"
  account_function_arn      = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-account"
  cut_queue_url             = "https://sqs.eu-north-1.amazonaws.com/123456789012/wardrobe-test-cut-queue"
  cut_queue_arn             = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-cut-queue"
  tag_queue_url             = "https://sqs.eu-north-1.amazonaws.com/123456789012/wardrobe-test-tag-queue"
  tag_queue_arn             = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-tag-queue"
  tag_model_id              = "eu.example.model"
  cdn_key_pair_id           = "KTEST"
  cdn_private_key_param     = "/wardrobe-test/cdn/private-key"
  cdn_private_key_param_arn = "arn:aws:ssm:eu-north-1:123456789012:parameter/wardrobe-test/cdn/private-key"
  api_id                    = "test"
  api_execution_arn         = "arn:aws:execute-api:eu-north-1:123456789012:test"
}

run "routes_and_throttles" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_route.health.route_key == "GET /v1/health" && aws_apigatewayv2_route.health.authorization_type == "NONE"
    error_message = "Only the health check is public."
  }

  assert {
    condition     = aws_apigatewayv2_route.signed_in.route_key == "ANY /v1/{proxy+}" && aws_apigatewayv2_route.signed_in.authorization_type == "JWT"
    error_message = "Every other route needs a verified token."
  }

  assert {
    condition     = aws_apigatewayv2_stage.http.default_route_settings[0].throttling_rate_limit == 20 && aws_apigatewayv2_stage.http.default_route_settings[0].throttling_burst_limit == 50
    error_message = "Stage throttles are 20 per second, burst 50."
  }
}

run "api_is_scoped_to_its_own_resources" {
  command = plan

  assert {
    condition = alltrue(flatten([
      for s in jsondecode(output.policy).Statement : [
        for r in flatten([s.Resource]) : r != "*" && strcontains(r, "wardrobe-test") || r == var.user_pool_arn
      ]
    ]))
    error_message = "No wildcard resources, nothing outside this stack."
  }

  assert {
    condition = alltrue(flatten([
      for s in jsondecode(output.policy).Statement : [for a in flatten([s.Action]) : !endswith(a, "*") && a != "dynamodb:Scan"]
    ]))
    error_message = "Actions are listed one by one, and the table is never scanned."
  }

  assert {
    condition = alltrue([
      for s in jsondecode(output.policy).Statement :
      s.Sid != "Data" || s.Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"] == ["SYSTEM", "PEOPLE", "USER#*"]
    ])
    error_message = "Table access is limited to the SYSTEM, PEOPLE and USER# partitions."
  }

  assert {
    condition     = module.fn.memory == 1024 && module.fn.timeout == 15 && module.fn.handler == "wardrobe_api.http.handler"
    error_message = "Contract section 4.3."
  }
}
