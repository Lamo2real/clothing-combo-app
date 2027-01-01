# The API function, and the routes, authorizer and stage of the HTTP API in front of it (modules/http_api). CloudFront serves it at /v1/* on the app's own origin, so there is
# no CORS. API Gateway checks the Cognito access token on every route but the health check.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  tags = { Component = "api" }
}

module "fn" {
  source        = "../function"
  function_name = "${var.name}-api"
  component     = "api"
  handler       = "wardrobe_api.http.handler"
  zip_path      = var.lambda_zip_path
  memory        = 1024
  timeout       = 15
  boundary_arn  = var.boundary_arn
  environment = {
    TABLE_NAME            = var.table_name
    MEDIA_BUCKET          = var.media_bucket
    USER_POOL_ID          = var.user_pool_id
    ACCOUNT_FUNCTION      = var.account_function_name
    CUT_QUEUE_URL         = var.cut_queue_url
    TAG_QUEUE_URL         = var.tag_queue_url
    TAG_MODEL_ID          = var.tag_model_id
    CDN_KEY_PAIR_ID       = var.cdn_key_pair_id
    CDN_PRIVATE_KEY_PARAM = var.cdn_private_key_param
    APP_ORIGIN            = var.app_origin
    APP_VERSION           = var.app_version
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
    # Presigned upload posts (originals and baked atlases) are signed with this role.
    { Sid = "Upload", Action = ["s3:PutObject"], Resource = ["${var.media_bucket_arn}/in/*", "${var.media_bucket_arn}/img/*"] },
    { Sid = "Read", Action = ["s3:GetObject"], Resource = ["${var.media_bucket_arn}/in/*", "${var.media_bucket_arn}/img/*", "${var.media_bucket_arn}/export/*"] },
    { Sid = "Delete", Action = ["s3:DeleteObject"], Resource = ["${var.media_bucket_arn}/in/*", "${var.media_bucket_arn}/img/*"] },
    # IfExists: asking whether one object exists carries no prefix, and must answer "not found", not "denied".
    { Sid = "List", Action = ["s3:ListBucket"], Resource = [var.media_bucket_arn], Condition = { StringLikeIfExists = { "s3:prefix" = ["in/*", "img/*"] } } },
    { Sid = "Queue", Action = ["sqs:SendMessage"], Resource = [var.cut_queue_arn, var.tag_queue_arn] },
    { Sid = "AccountJobs", Action = ["lambda:InvokeFunction"], Resource = [var.account_function_arn] },
    { Sid = "SigningKey", Action = ["ssm:GetParameter"], Resource = [var.cdn_private_key_param_arn] },
    { Sid = "SignOut", Action = ["cognito-idp:AdminUserGlobalSignOut", "cognito-idp:AdminDisableUser"], Resource = [var.user_pool_arn] },
  ]
}

resource "aws_apigatewayv2_authorizer" "jwt" {
  api_id           = var.api_id
  name             = "cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  jwt_configuration {
    issuer   = var.jwt_issuer
    audience = [var.jwt_audience]
  }
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = var.api_id
  integration_type       = "AWS_PROXY"
  integration_uri        = module.fn.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 15000
}

resource "aws_apigatewayv2_route" "health" {
  api_id             = var.api_id
  route_key          = "GET /v1/health"
  target             = "integrations/${aws_apigatewayv2_integration.api.id}"
  authorization_type = "NONE"
}

resource "aws_apigatewayv2_route" "signed_in" {
  api_id             = var.api_id
  route_key          = "ANY /v1/{proxy+}"
  target             = "integrations/${aws_apigatewayv2_integration.api.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.jwt.id
}

# No access log: turning it on for an HTTP API writes an account-wide CloudWatch Logs policy, and this account is
# shared (docs/CONTRACTS.md section 5).
resource "aws_apigatewayv2_stage" "http" {
  api_id      = var.api_id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_rate_limit  = 20
    throttling_burst_limit = 50
  }
  tags = local.tags
}

resource "aws_lambda_permission" "http" {
  statement_id  = "http-api"
  action        = "lambda:InvokeFunction"
  function_name = module.fn.name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${var.api_execution_arn}/*/*"
}
