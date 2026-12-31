mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:/aws/lambda/wardrobe-test-fn" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/wardrobe-test-fn-role" }
  }
  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-fn" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { repository_url = "123456789012.dkr.ecr.eu-north-1.amazonaws.com/wardrobe-test-cut" }
  }
}

# for_each queues get distinct ARNs so the scope assertions can tell them apart.
override_resource {
  override_during = plan
  target          = aws_sqs_queue.this["cut"]
  values          = { arn = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-cut-queue", url = "https://sqs.test/wardrobe-test-cut-queue" }
}
override_resource {
  override_during = plan
  target          = aws_sqs_queue.this["tag"]
  values          = { arn = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-tag-queue", url = "https://sqs.test/wardrobe-test-tag-queue" }
}
override_resource {
  override_during = plan
  target          = aws_sqs_queue.dlq["cut"]
  values          = { arn = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-cut-dlq" }
}
override_resource {
  override_during = plan
  target          = aws_sqs_queue.dlq["tag"]
  values          = { arn = "arn:aws:sqs:eu-north-1:123456789012:wardrobe-test-tag-dlq" }
}

variables {
  name             = "wardrobe-test"
  region           = "eu-north-1"
  account_id       = "123456789012"
  lambda_zip_path  = "main.tf"
  boundary_arn     = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
  app_version      = "test"
  table_name       = "wardrobe-test-data"
  table_arn        = "arn:aws:dynamodb:eu-north-1:123456789012:table/wardrobe-test-data"
  media_bucket     = "wardrobe-test-media"
  media_bucket_arn = "arn:aws:s3:::wardrobe-test-media"
  tag_model_id     = "eu.example.model"
  cut_image_tag    = "cut-test"
}

run "queues_retry_then_dead_letter" {
  command = plan

  assert {
    condition     = aws_sqs_queue.this["cut"].visibility_timeout_seconds == 360 && aws_sqs_queue.this["tag"].visibility_timeout_seconds == 900
    error_message = "Visibility is six function timeouts."
  }

  assert {
    condition = alltrue([
      for k, q in aws_sqs_queue.this : jsondecode(q.redrive_policy).maxReceiveCount == 3 && jsondecode(q.redrive_policy).deadLetterTargetArn == aws_sqs_queue.dlq[k].arn
    ])
    error_message = "Three tries, then the queue's own dead-letter queue."
  }

  assert {
    condition     = output.triggers["cut"].concurrency == 10 && output.triggers["tag"].concurrency == 5
    error_message = "Maximum concurrency: cut 10, tag 5."
  }

  assert {
    condition     = alltrue([for k, t in output.triggers : t.queue_arn == aws_sqs_queue.this[k].arn]) && length(output.triggers) == 2
    error_message = "Each queue has its trigger (modules/triggers)."
  }

  assert {
    condition     = one(aws_s3_bucket_notification.uploads.queue).filter_prefix == "in/"
    error_message = "Only uploads start the pipeline."
  }

  assert {
    condition     = module.cut.memory == 6144 && module.cut.timeout == 60 && module.tag.memory == 512 && module.tag.timeout == 150 && module.tag.handler == "wardrobe_api.tag.handler"
    error_message = "Contract section 4.3."
  }
}

run "least_privilege_per_step" {
  command = plan

  assert {
    condition = alltrue([
      for s in jsondecode(output.cut_policy).Statement :
      !anytrue([for a in flatten([s.Action]) : startswith(a, "bedrock:")])
    ])
    error_message = "The cut step cannot call a model."
  }

  assert {
    condition = [for s in jsondecode(output.cut_policy).Statement : s.Resource if s.Sid == "ReadOriginals"] == [["arn:aws:s3:::wardrobe-test-media/in/*"]] && [
      for s in jsondecode(output.cut_policy).Statement : s.Resource if s.Sid == "WriteCutouts"
    ] == [["arn:aws:s3:::wardrobe-test-media/img/*"]]
    error_message = "Cut reads originals and writes cut-outs, nothing else in the bucket."
  }

  assert {
    condition = [for s in jsondecode(output.cut_policy).Statement : s.Resource if s.Sid == "CleanUp"] == [[
      "arn:aws:s3:::wardrobe-test-media/in/*", "arn:aws:s3:::wardrobe-test-media/img/*",
    ]]
    error_message = "Cut deletes orphaned originals and replaced cut-outs, under in/ and img/ only."
  }

  assert {
    condition = [
      for s in jsondecode(output.cut_policy).Statement : s.Condition.StringLikeIfExists["s3:prefix"] if s.Sid == "List"
    ] == [["in/*", "img/*"]]
    error_message = "Cut lists only its own prefixes, so a missing photo reads as not found."
  }

  assert {
    condition = [for s in jsondecode(output.tag_policy).Statement : s.Resource if s.Sid == "ModelProject"] == [
      ["arn:aws:bedrock:eu-north-1:123456789012:project/default"]
    ]
    error_message = "Converse needs the model on the default project too, and no other project."
  }

  assert {
    condition = alltrue([
      for s in jsondecode(output.tag_policy).Statement :
      !anytrue([for r in flatten([s.Resource]) : endswith(r, "/in/*") || r == "*"])
    ])
    error_message = "Tag never sees originals and has no wildcard resource."
  }

  assert {
    condition = [
      for s in jsondecode(output.tag_policy).Statement : s.Condition.StringEquals["bedrock:InferenceProfileArn"] if s.Sid == "ModelThroughProfile"
    ] == ["arn:aws:bedrock:eu-north-1:123456789012:inference-profile/eu.example.model"]
    error_message = "The model is reachable only through the EU profile."
  }
}
