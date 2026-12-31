mock_provider "aws" {}

variables {
  triggers = {
    cut = {
      queue_arn    = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-cut-queue"
      function_arn = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-cut"
      concurrency  = 10
    }
  }
}

run "one_message_at_a_time" {
  command = plan

  assert {
    condition     = alltrue([for m in aws_lambda_event_source_mapping.queue : m.batch_size == 1 && m.function_response_types == toset(["ReportBatchItemFailures"])])
    error_message = "One message at a time, failures reported per message."
  }

  assert {
    condition     = aws_lambda_event_source_mapping.queue["cut"].scaling_config[0].maximum_concurrency == 10 && aws_lambda_event_source_mapping.queue["cut"].function_name == var.triggers["cut"].function_arn
    error_message = "Each queue feeds its function, up to its concurrency."
  }

  assert {
    condition     = alltrue([for m in aws_lambda_event_source_mapping.queue : length(coalesce(m.tags, {})) == 0])
    error_message = "Triggers carry no tags: the deploy role cannot tag one."
  }
}
