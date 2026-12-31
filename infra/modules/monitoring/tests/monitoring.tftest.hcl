mock_provider "aws" {
  override_during = plan

  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:eu-north-1:123456789012:wardrobe-test-alarms" }
  }
}

variables {
  name                 = "wardrobe-test"
  project              = "wardrobe"
  account_id           = "123456789012"
  function_names       = { api = "wardrobe-test-api", cut = "wardrobe-test-cut" }
  queue_names          = { cut = "wardrobe-test-cut-queue" }
  dlq_names            = { cut = "wardrobe-test-cut-dlq" }
  api_id               = "test"
  signup_function_name = "wardrobe-test-signup"
}

run "alarms_and_budget" {
  command = plan

  assert {
    condition     = toset(keys(aws_cloudwatch_metric_alarm.this)) == toset(["wardrobe-test-api-errors", "wardrobe-test-cut-errors", "wardrobe-test-cut-queue-age", "wardrobe-test-cut-dlq-depth", "wardrobe-test-api-5xx"])
    error_message = "Errors per function, queue age, dead letters and API 5xx."
  }

  assert {
    condition     = aws_budgets_budget.monthly.limit_amount == "30" && one(aws_budgets_budget.monthly.cost_filter).values == tolist(["user:Project$wardrobe"])
    error_message = "A 30 USD monthly budget filtered by the project tag."
  }

  assert {
    condition     = length(aws_sns_topic_subscription.email) == 0
    error_message = "No address, no subscription."
  }
}

run "refused_sign_ups_do_not_alarm" {
  command = plan

  assert {
    condition     = !contains(keys(aws_cloudwatch_metric_alarm.this), "wardrobe-test-signup-errors") && aws_cloudwatch_metric_alarm.signup_errors.alarm_name == "wardrobe-test-signup-errors"
    error_message = "Sign-up has one errors alarm, and it is not the plain one."
  }

  assert {
    condition     = [for q in aws_cloudwatch_metric_alarm.signup_errors.metric_query : q.expression if coalesce(q.return_data, false)] == ["errors - FILL(refused, 0)"]
    error_message = "Only errors that are not refusals raise the alarm."
  }

  # The event name is read from the handler, so renaming it there fails here.
  assert {
    condition     = aws_cloudwatch_log_metric_filter.signup_refused.pattern == "{ $.event = \"signup.refused\" }" && strcontains(file("../../../api/src/wardrobe_api/signup.py"), "\"signup.refused\"")
    error_message = "The filter counts the event the signup function logs when it refuses."
  }

  assert {
    condition     = aws_cloudwatch_log_metric_filter.signup_refused.log_group_name == "/aws/lambda/wardrobe-test-signup" && length(aws_cloudwatch_metric_alarm.signup_errors.alarm_actions) == 1
    error_message = "It reads the signup log group and tells the alarm topic."
  }
}

run "with_an_address" {
  command = plan

  variables {
    alarm_email = "alarms@example.test"
  }

  assert {
    condition     = length(aws_sns_topic_subscription.email) == 1
    error_message = "The address is subscribed."
  }
}
