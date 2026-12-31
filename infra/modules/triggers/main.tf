# Queue to function. Apart from modules/pipeline because envs/prod gives this module a provider without default tags:
# tagging needs lambda:TagResource, and IAM cannot keep that off another app's trigger. The deploy role manages these
# by the function they feed (infra/bootstrap).
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

resource "aws_lambda_event_source_mapping" "queue" {
  for_each                = var.triggers
  event_source_arn        = each.value.queue_arn
  function_name           = each.value.function_arn
  batch_size              = 1
  function_response_types = ["ReportBatchItemFailures"]
  scaling_config {
    maximum_concurrency = each.value.concurrency
  }
}
