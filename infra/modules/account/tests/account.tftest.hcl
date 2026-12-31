mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-account" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-test-account-role" }
  }
  mock_resource "aws_sqs_queue" {
    defaults = { arn = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-account-dlq" }
  }
}

variables {
  name             = "wardrobe-test"
  lambda_zip_path  = "main.tf"
  boundary_arn     = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  app_version      = "test"
  table_name       = "wardrobe-test-data"
  table_arn        = "arn:aws:dynamodb:eu-north-1:123456789012:table/wardrobe-test-data"
  media_bucket     = "wardrobe-test-media"
  media_bucket_arn = "arn:aws:s3:::wardrobe-test-media"
  user_pool_id     = "eu-north-1_TEST"
  user_pool_arn    = "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_TEST"
}

run "account_jobs" {
  command = plan

  assert {
    condition     = module.fn.memory == 1024 && module.fn.timeout == 900 && module.fn.handler == "wardrobe_api.account.handler"
    error_message = "Contract section 4.3."
  }

  assert {
    condition     = one(one(aws_lambda_function_event_invoke_config.this.destination_config).on_failure).destination == aws_sqs_queue.dlq.arn
    error_message = "Failed runs are kept in the dead-letter queue."
  }

  assert {
    condition = alltrue(flatten([
      for s in jsondecode(output.policy).Statement : [
        for r in flatten([s.Resource]) : r != "*" && (strcontains(r, "wardrobe-test") || r == var.user_pool_arn)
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
}
