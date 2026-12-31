# Cognito's PreSignUp and PostConfirmation triggers: the sign-up switch, the daily cap and the new profile. Any error
# refuses the sign-up. No USER_POOL_ID here (the pool needs this function first); the trigger event carries it.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

module "fn" {
  source        = "../function"
  function_name = "${var.name}-signup"
  component     = "signup"
  handler       = "wardrobe_api.signup.handler"
  zip_path      = var.lambda_zip_path
  memory        = 256
  timeout       = 5 # Cognito waits at most 5 seconds for a trigger
  boundary_arn  = var.boundary_arn
  environment = {
    TABLE_NAME  = var.table_name
    APP_VERSION = var.app_version
  }
  statements = [{
    Sid       = "Data"
    Action    = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"]
    Resource  = [var.table_arn]
    Condition = { "ForAllValues:StringLike" = { "dynamodb:LeadingKeys" = ["SYSTEM", "USER#*"] } }
  }]
}
