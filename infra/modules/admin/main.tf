# Who uses the app, and managing their accounts. Its own function so that its role can be this small: it cannot read a
# profile, a garment, an outfit or a photo (docs/CONTRACTS.md section 4.5). Deleting someone is handed to the account
# function, which answers nothing back.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

module "fn" {
  source        = "../function"
  function_name = "${var.name}-admin"
  component     = "admin"
  handler       = "wardrobe_api.admin.handler"
  zip_path      = var.lambda_zip_path
  memory        = 512
  timeout       = 15
  boundary_arn  = var.boundary_arn
  environment = {
    TABLE_NAME       = var.table_name
    USER_POOL_ID     = var.user_pool_id
    ACCOUNT_FUNCTION = var.account_function_name
    APP_VERSION      = var.app_version
  }
  statements = [
    {
      Sid       = "PeopleOnly"
      Action    = ["dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:UpdateItem"]
      Resource  = [var.table_arn]
      Condition = { "ForAllValues:StringEquals" = { "dynamodb:LeadingKeys" = ["PEOPLE"] } }
    },
    {
      Sid = "ManagePeople"
      Action = [
        "cognito-idp:ListUsers", "cognito-idp:ListUsersInGroup", "cognito-idp:AdminGetUser", "cognito-idp:AdminCreateUser",
        "cognito-idp:AdminDisableUser", "cognito-idp:AdminEnableUser", "cognito-idp:AdminUserGlobalSignOut",
      ]
      Resource = [var.user_pool_arn]
    },
    { Sid = "DeleteSomeone", Action = ["lambda:InvokeFunction"], Resource = [var.account_function_arn] },
  ]
}

resource "aws_apigatewayv2_integration" "admin" {
  api_id                 = var.api_id
  integration_type       = "AWS_PROXY"
  integration_uri        = module.fn.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 15000
}

# More exact than the API's own ANY /v1/{proxy+}, so it wins for these paths.
resource "aws_apigatewayv2_route" "admin" {
  api_id             = var.api_id
  route_key          = "ANY /v1/admin/{proxy+}"
  target             = "integrations/${aws_apigatewayv2_integration.admin.id}"
  authorization_type = "JWT"
  authorizer_id      = var.authorizer_id
}

resource "aws_lambda_permission" "http" {
  statement_id  = "http-api"
  action        = "lambda:InvokeFunction"
  function_name = module.fn.name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${var.api_execution_arn}/*/*"
}
