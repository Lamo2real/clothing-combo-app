# Export and account deletion, started by the API as an async invoke. A run that keeps failing lands in the
# dead-letter queue, which has an alarm.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  prefixes = ["in", "img", "export"]
  objects  = [for p in local.prefixes : "${var.media_bucket_arn}/${p}/*"]
}

resource "aws_sqs_queue" "dlq" {
  name                      = "${var.name}-account-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
  tags                      = { Component = "account" }
}

module "fn" {
  source        = "../function"
  function_name = "${var.name}-account"
  component     = "account"
  handler       = "wardrobe_api.account.handler"
  zip_path      = var.lambda_zip_path
  memory        = 1024
  timeout       = 900
  boundary_arn  = var.boundary_arn
  environment = {
    TABLE_NAME   = var.table_name
    MEDIA_BUCKET = var.media_bucket
    USER_POOL_ID = var.user_pool_id
    APP_VERSION  = var.app_version
  }
  statements = [
    {
      Sid = "Data"
      Action = [
        "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query",
        "dynamodb:BatchGetItem", "dynamodb:BatchWriteItem", "dynamodb:ConditionCheckItem",
      ]
      Resource  = [var.table_arn, "${var.table_arn}/index/gsi1"]
      Condition = { "ForAllValues:StringLike" = { "dynamodb:LeadingKeys" = ["SYSTEM", "PEOPLE", "USER#*"] } }
    },
    { Sid = "ReadAndPurge", Action = ["s3:GetObject", "s3:DeleteObject"], Resource = local.objects },
    { Sid = "WriteExport", Action = ["s3:PutObject", "s3:AbortMultipartUpload"], Resource = ["${var.media_bucket_arn}/export/*"] },
    { Sid = "List", Action = ["s3:ListBucket"], Resource = [var.media_bucket_arn], Condition = { StringLikeIfExists = { "s3:prefix" = [for p in local.prefixes : "${p}/*"] } } },
    {
      Sid      = "DeleteUser"
      Action   = ["cognito-idp:AdminGetUser", "cognito-idp:AdminUserGlobalSignOut", "cognito-idp:AdminDisableUser", "cognito-idp:AdminDeleteUser"]
      Resource = [var.user_pool_arn]
    },
    { Sid = "FailedRuns", Action = ["sqs:SendMessage"], Resource = [aws_sqs_queue.dlq.arn] },
  ]
}

resource "aws_lambda_function_event_invoke_config" "this" {
  function_name                = module.fn.name
  maximum_retry_attempts       = 2
  maximum_event_age_in_seconds = 21600
  destination_config {
    on_failure {
      destination = aws_sqs_queue.dlq.arn
    }
  }
}
