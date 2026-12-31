mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-fn" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-test-fn-role" }
  }
}

variables {
  function_name = "wardrobe-test-fn"
  component     = "test"
  memory        = 256
  timeout       = 5
  environment   = { TABLE_NAME = "t" }
  statements    = []
  boundary_arn  = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  handler       = "wardrobe_api.signup.handler"
  zip_path      = "main.tf"
}

run "own_logs_only_and_bounded" {
  command = plan

  assert {
    condition     = aws_iam_role.this.permissions_boundary == var.boundary_arn
    error_message = "Every function role carries the permissions boundary."
  }

  assert {
    condition = jsondecode(aws_iam_role_policy.this.policy).Statement == [{
      Sid      = "Logs"
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-fn:*"
    }]
    error_message = "With no statements a function may only write its own log group."
  }

  assert {
    condition     = aws_lambda_function.this.architectures == tolist(["arm64"]) && aws_lambda_function.this.runtime == "python3.13"
    error_message = "Functions run Python 3.13 on arm64."
  }
}
