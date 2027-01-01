# The most any wardrobe-prod-* role can ever do, whatever is attached to it. The deploy role can only create roles
# that carry it, so it cannot make itself (or a function) an administrator or reach another app's data.
locals {
  account_id = data.aws_caller_identity.me.account_id
  arn        = "${var.region}:${local.account_id}"
}

resource "aws_iam_policy" "boundary" {
  name        = "${local.prefix}-role-boundary"
  description = "Permissions boundary of every wardrobe-prod-* role."
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "Logs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:${local.arn}:log-group:/aws/lambda/${local.prefix}-*"
      },
      {
        Sid      = "Table"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:BatchGetItem", "dynamodb:BatchWriteItem", "dynamodb:ConditionCheckItem"]
        Resource = "arn:aws:dynamodb:${local.arn}:table/${local.prefix}-*"
      },
      {
        Sid      = "Buckets"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:ListBucket", "s3:AbortMultipartUpload"]
        Resource = "arn:aws:s3:::${local.prefix}-*"
      },
      {
        Sid      = "NeverTheState"
        Effect   = "Deny"
        Action   = "s3:*"
        Resource = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"]
      },
      {
        Sid      = "Queues"
        Effect   = "Allow"
        Action   = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:ChangeMessageVisibility", "sqs:GetQueueAttributes"]
        Resource = "arn:aws:sqs:${local.arn}:${local.prefix}-*"
      },
      {
        Sid      = "Functions"
        Effect   = "Allow"
        Action   = "lambda:InvokeFunction"
        Resource = "arn:aws:lambda:${local.arn}:function:${local.prefix}-*"
      },
      {
        Sid      = "Parameters"
        Effect   = "Allow"
        Action   = "ssm:GetParameter"
        Resource = "arn:aws:ssm:${local.arn}:parameter/${local.prefix}/*"
      },
      {
        Sid       = "OwnUserPool"
        Effect    = "Allow"
        Action    = ["cognito-idp:AdminGetUser", "cognito-idp:AdminUserGlobalSignOut", "cognito-idp:AdminDisableUser", "cognito-idp:AdminDeleteUser", "cognito-idp:AdminEnableUser", "cognito-idp:AdminCreateUser", "cognito-idp:ListUsers", "cognito-idp:ListUsersInGroup"]
        Resource  = "arn:aws:cognito-idp:${local.arn}:userpool/*"
        Condition = { StringEquals = { "aws:ResourceTag/Project" = local.project } }
      },
      {
        Sid    = "TaggingModel"
        Effect = "Allow"
        Action = "bedrock:InvokeModel"
        Resource = [
          "arn:aws:bedrock:${local.arn}:inference-profile/eu.anthropic.claude-*",
          "arn:aws:bedrock:eu-*::foundation-model/anthropic.claude-*",
          # Converse also checks InvokeModel on the project the call runs in (API reference, "Converse").
          "arn:aws:bedrock:${local.arn}:project/default",
        ]
      },
    ]
  })
}
