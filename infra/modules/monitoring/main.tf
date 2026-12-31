# Alarms to one SNS topic, and the monthly budget for everything tagged with this project.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  tags = { Component = "monitoring" }

  alarms = merge(
    # Sign-up has its own alarm below: a refused sign-up is an error to Lambda, but not a fault.
    { for k, fn in var.function_names : "${fn}-errors" => {
      namespace = "AWS/Lambda", metric = "Errors", dimensions = { FunctionName = fn }, statistic = "Sum", threshold = 0, periods = 1
      text      = "The ${k} function failed. See its log group /aws/lambda/${fn}."
    } },
    { for k, q in var.dlq_names : "${q}-depth" => {
      namespace = "AWS/SQS", metric = "ApproximateNumberOfMessagesVisible", dimensions = { QueueName = q }, statistic = "Maximum", threshold = 0, periods = 1
      text      = "Work gave up after its retries and waits in ${q}."
    } },
    # 30 minutes: a large import queues up, but it should still drain well within this.
    { for k, q in var.queue_names : "${q}-age" => {
      namespace = "AWS/SQS", metric = "ApproximateAgeOfOldestMessage", dimensions = { QueueName = q }, statistic = "Maximum", threshold = 1800, periods = 2
      text      = "The oldest message in ${q} has waited more than 30 minutes."
    } },
    { "${var.name}-api-5xx" = {
      namespace = "AWS/ApiGateway", metric = "5xx", dimensions = { ApiId = var.api_id }, statistic = "Sum", threshold = 0, periods = 1
      text      = "The API answered with a server error."
    } },
  )
}

# Not encrypted with the AWS managed SNS key: its policy does not let CloudWatch publish. Messages carry only names.
resource "aws_sns_topic" "alarms" {
  name = "${var.name}-alarms"
  tags = local.tags
}

resource "aws_sns_topic_policy" "alarms" {
  arn = aws_sns_topic.alarms.arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "AlarmsAndBudgetOfThisAccount"
      Effect    = "Allow"
      Principal = { Service = ["cloudwatch.amazonaws.com", "budgets.amazonaws.com"] }
      Action    = "sns:Publish"
      Resource  = aws_sns_topic.alarms.arn
      Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } }
    }]
  })
}

# The address is confirmed from the email AWS sends.
resource "aws_sns_topic_subscription" "email" {
  count     = nonsensitive(var.alarm_email != "") ? 1 : 0
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

resource "aws_cloudwatch_metric_alarm" "this" {
  for_each            = local.alarms
  alarm_name          = each.key
  alarm_description   = each.value.text
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = each.value.statistic
  threshold           = each.value.threshold
  evaluation_periods  = each.value.periods
  period              = 300
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  tags                = local.tags
}

# Cognito can only be told "no" by an error, so Lambda counts every refused sign-up (switch off, places taken, no
# consent) as one. signup.py logs each as signup.refused; this alarm is for the errors that are left over.
resource "aws_cloudwatch_log_metric_filter" "signup_refused" {
  name           = "${var.name}-signup-refused"
  log_group_name = "/aws/lambda/${var.signup_function_name}"
  pattern        = "{ $.event = \"signup.refused\" }"

  metric_transformation {
    name      = "SignupRefused"
    namespace = var.name
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "signup_errors" {
  alarm_name          = "${var.signup_function_name}-errors"
  alarm_description   = "The signup function failed, other than by refusing. See its log group /aws/lambda/${var.signup_function_name}."
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  tags                = local.tags

  metric_query {
    id = "errors"
    metric {
      namespace   = "AWS/Lambda"
      metric_name = "Errors"
      dimensions  = { FunctionName = var.signup_function_name }
      stat        = "Sum"
      period      = 300
    }
  }

  metric_query {
    id = "refused"
    metric {
      namespace   = var.name
      metric_name = aws_cloudwatch_log_metric_filter.signup_refused.metric_transformation[0].name
      stat        = "Sum"
      period      = 300
    }
  }

  metric_query {
    id          = "failures"
    expression  = "errors - FILL(refused, 0)"
    label       = "Sign-up failures"
    return_data = true
  }
}

# Counts only costs carrying the Project tag, which must be activated once as a cost allocation tag (DEPLOYMENT.md).
# The tagger's model calls go through a system inference profile, which carries no tag of ours: do not rely on this
# budget for them. The daily photo limits are what bound that spend.
resource "aws_budgets_budget" "monthly" {
  name         = "${var.name}-monthly"
  budget_type  = "COST"
  limit_amount = "30"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  tags         = local.tags

  cost_filter {
    name   = "TagKeyValue"
    values = [format("user:Project$%s", var.project)]
  }

  dynamic "notification" {
    for_each = [
      { type = "ACTUAL", threshold = 50 },
      { type = "ACTUAL", threshold = 80 },
      { type = "ACTUAL", threshold = 100 },
      { type = "FORECASTED", threshold = 100 },
    ]
    content {
      comparison_operator       = "GREATER_THAN"
      notification_type         = notification.value.type
      threshold                 = notification.value.threshold
      threshold_type            = "PERCENTAGE"
      subscriber_sns_topic_arns = [aws_sns_topic.alarms.arn]
    }
  }

  depends_on = [aws_sns_topic_policy.alarms]
}
