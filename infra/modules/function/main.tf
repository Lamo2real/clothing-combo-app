# One Lambda with its log group and its own least-privilege role. Every function of the stack is made here, so
# every role carries the permissions boundary and can write only its own log group.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  is_image = var.image_uri != ""
}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/aws/lambda/${var.function_name}"
  retention_in_days = var.log_retention_days
  tags              = { Component = var.component }
}

resource "aws_iam_role" "this" {
  name                 = "${var.function_name}-role"
  permissions_boundary = var.boundary_arn
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = { Component = var.component }
}

resource "aws_iam_role_policy" "this" {
  name = "least-privilege"
  role = aws_iam_role.this.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{
        Sid      = "Logs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.this.arn}:*"
      }],
      [for s in var.statements : merge({ Effect = "Allow" }, s)],
    )
  })
}

resource "aws_lambda_function" "this" {
  function_name = var.function_name
  role          = aws_iam_role.this.arn
  architectures = ["arm64"]
  memory_size   = var.memory
  timeout       = var.timeout

  package_type     = local.is_image ? "Image" : "Zip"
  image_uri        = local.is_image ? var.image_uri : null
  runtime          = local.is_image ? null : "python3.13"
  handler          = local.is_image ? null : var.handler
  filename         = local.is_image ? null : var.zip_path
  source_code_hash = local.is_image ? null : filebase64sha256(var.zip_path)

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.this.name
  }
  environment {
    variables = var.environment
  }

  tags = { Component = var.component }
  # The role's policy must exist before the function first runs.
  depends_on = [aws_iam_role_policy.this]
}
