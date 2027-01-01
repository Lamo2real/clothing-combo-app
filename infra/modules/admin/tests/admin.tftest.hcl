mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-admin" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-test-admin-role" }
  }
  mock_resource "aws_lambda_function" {
    defaults = {
      arn        = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-admin"
      invoke_arn = "arn:aws:apigateway:eu-north-1:lambda:path/2015-03-31/functions/arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-admin/invocations"
    }
  }
}

variables {
  name                  = "wardrobe-test"
  api_id                = "test"
  api_execution_arn     = "arn:aws:execute-api:eu-north-1:123456789012:test"
  authorizer_id         = "auth1"
  lambda_zip_path       = "main.tf"
  boundary_arn          = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  app_version           = "test"
  table_name            = "wardrobe-test-data"
  table_arn             = "arn:aws:dynamodb:eu-north-1:123456789012:table/wardrobe-test-data"
  user_pool_id          = "eu-north-1_TEST"
  user_pool_arn         = "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_TEST"
  account_function_name = "wardrobe-test-account"
  account_function_arn  = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-account"
}

run "an_admin_cannot_reach_what_people_add" {
  command = plan

  assert {
    condition     = toset([for s in jsondecode(output.policy).Statement : s.Sid]) == toset(["Logs", "PeopleOnly", "ManagePeople", "DeleteSomeone"])
    error_message = "No other permission, and none on photos."
  }

  assert {
    condition = alltrue([for s in jsondecode(output.policy).Statement :
      s.Sid != "PeopleOnly" || (s.Condition["ForAllValues:StringEquals"]["dynamodb:LeadingKeys"] == ["PEOPLE"] && s.Resource == [var.table_arn])
    ])
    error_message = "Only the PEOPLE partition: never a profile, a garment or the index."
  }

  assert {
    condition = alltrue(flatten([for s in jsondecode(output.policy).Statement : [for a in flatten([s.Action]) :
      !strcontains(a, "*") && !startswith(a, "s3:") && !contains(["dynamodb:Scan", "dynamodb:Query", "cognito-idp:AdminAddUserToGroup", "cognito-idp:AdminSetUserPassword"], a)
    ]]))
    error_message = "Actions are listed one by one; it reads no photos, makes no admins and sets no passwords."
  }

  assert {
    condition     = aws_apigatewayv2_route.admin.route_key == "ANY /v1/admin/{proxy+}" && aws_apigatewayv2_route.admin.authorization_type == "JWT" && aws_apigatewayv2_route.admin.authorizer_id == "auth1"
    error_message = "Every admin call needs a verified token."
  }

  assert {
    condition     = module.fn.memory == 512 && module.fn.timeout == 15 && module.fn.handler == "wardrobe_api.admin.handler"
    error_message = "Contract section 4.3."
  }
}
