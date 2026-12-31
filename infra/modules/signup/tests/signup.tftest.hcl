mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-signup" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-test-signup-role" }
  }
}

variables {
  name            = "wardrobe-test"
  lambda_zip_path = "main.tf"
  boundary_arn    = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  app_version     = "test"
  table_name      = "wardrobe-test-data"
  table_arn       = "arn:aws:dynamodb:eu-north-1:123456789012:table/wardrobe-test-data"
}

run "signup_reaches_only_the_table" {
  command = plan

  assert {
    condition = toset(flatten([for s in jsondecode(output.policy).Statement : s.Action])) == toset([
      "logs:CreateLogStream", "logs:PutLogEvents",
      "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem",
    ])
    error_message = "Signup may only log and read and write profile and counter items."
  }

  assert {
    condition = alltrue([
      for s in jsondecode(output.policy).Statement :
      s.Sid != "Data" || (s.Resource == [var.table_arn] && s.Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"] == ["SYSTEM", "USER#*"])
    ])
    error_message = "Signup is limited to this table and the SYSTEM and USER# partitions."
  }

  assert {
    condition     = module.fn.timeout == 5 && module.fn.memory == 256 && module.fn.handler == "wardrobe_api.signup.handler"
    error_message = "Contract section 4.3."
  }
}
