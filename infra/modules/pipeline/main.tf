# The photo pipeline: an upload under in/ -> cut queue -> cut (container) -> tag queue -> tag (Bedrock). Each queue
# has a dead-letter queue, a capped concurrency and a visibility timeout of six function timeouts.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  tags = { Component = "pipeline" }

  queues = {
    cut = { timeout = 60, concurrency = 10 }
    tag = { timeout = 150, concurrency = 5 }
  }

  cut_name = "${var.name}-cut"
  consume  = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:ChangeMessageVisibility", "sqs:GetQueueAttributes"]
  item_access = {
    Sid       = "Data"
    Action    = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:ConditionCheckItem"]
    Resource  = [var.table_arn, "${var.table_arn}/index/gsi1"]
    Condition = { "ForAllValues:StringLike" = { "dynamodb:LeadingKeys" = ["SYSTEM", "USER#*"] } }
  }

  # A call through the EU inference profile is allowed on the profile and, only through it, on the model in the EU
  # region that serves it.
  profile_arn = "arn:aws:bedrock:${var.region}:${var.account_id}:inference-profile/${var.tag_model_id}"
  model_arn   = "arn:aws:bedrock:eu-*::foundation-model/${trimprefix(var.tag_model_id, "eu.")}"
}

resource "aws_sqs_queue" "dlq" {
  for_each                  = local.queues
  name                      = "${var.name}-${each.key}-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
  tags                      = local.tags
}

resource "aws_sqs_queue" "this" {
  for_each                   = local.queues
  name                       = "${var.name}-${each.key}-queue"
  visibility_timeout_seconds = 6 * each.value.timeout
  message_retention_seconds  = 345600
  sqs_managed_sse_enabled    = true
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.dlq[each.key].arn, maxReceiveCount = 3 })
  tags                       = local.tags
}

resource "aws_sqs_queue_policy" "cut" {
  queue_url = aws_sqs_queue.this["cut"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "UploadsOfOurBucket"
      Effect    = "Allow"
      Principal = { Service = "s3.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.this["cut"].arn
      Condition = {
        ArnEquals    = { "aws:SourceArn" = var.media_bucket_arn }
        StringEquals = { "aws:SourceAccount" = var.account_id }
      }
    }]
  })
}

# Only in/: the cut-outs written under img/ must never start the pipeline again.
resource "aws_s3_bucket_notification" "uploads" {
  bucket = var.media_bucket
  queue {
    queue_arn     = aws_sqs_queue.this["cut"].arn
    events        = ["s3:ObjectCreated:*"]
    filter_prefix = "in/"
  }
  depends_on = [aws_sqs_queue_policy.cut]
}

resource "aws_ecr_repository" "cut" {
  name                 = local.cut_name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  tags = local.tags
}

resource "aws_ecr_lifecycle_policy" "cut" {
  repository = aws_ecr_repository.cut.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 5 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 5 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_ecr_repository_policy" "cut" {
  repository = aws_ecr_repository.cut.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "LambdaPull"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
      Condition = { StringEquals = { "aws:sourceArn" = "arn:aws:lambda:${var.region}:${var.account_id}:function:${local.cut_name}" } }
    }]
  })
}

# Pushes the image before the function points at it. The script does nothing when the tag is already there.
resource "terraform_data" "image" {
  triggers_replace = [aws_ecr_repository.cut.repository_url, var.cut_image_tag]

  provisioner "local-exec" {
    command = "bash \"$PUSH_SCRIPT\""
    environment = {
      PUSH_SCRIPT = abspath("${path.module}/../../../scripts/push-image.sh")
      REPO_URL    = aws_ecr_repository.cut.repository_url
      IMAGE_TAG   = var.cut_image_tag
      AWS_REGION  = var.region
    }
  }
}

module "cut" {
  source        = "../function"
  function_name = local.cut_name
  component     = "pipeline"
  image_uri     = "${aws_ecr_repository.cut.repository_url}:${var.cut_image_tag}"
  memory        = 6144
  timeout       = local.queues.cut.timeout
  boundary_arn  = var.boundary_arn
  environment = {
    TABLE_NAME    = var.table_name
    MEDIA_BUCKET  = var.media_bucket
    TAG_QUEUE_URL = aws_sqs_queue.this["tag"].url
    APP_VERSION   = var.app_version
  }
  statements = [
    { Sid = "Consume", Action = local.consume, Resource = [aws_sqs_queue.this["cut"].arn] },
    { Sid = "ReadOriginals", Action = ["s3:GetObject"], Resource = ["${var.media_bucket_arn}/in/*"] },
    { Sid = "WriteCutouts", Action = ["s3:PutObject"], Resource = ["${var.media_bucket_arn}/img/*"] },
    # A photo that lands after its item or account is gone, and cut-outs that were replaced, are deleted.
    { Sid = "CleanUp", Action = ["s3:DeleteObject"], Resource = ["${var.media_bucket_arn}/in/*", "${var.media_bucket_arn}/img/*"] },
    # Without it a missing photo reads as "access denied", not "not found". IfExists: a read carries no prefix.
    { Sid = "List", Action = ["s3:ListBucket"], Resource = [var.media_bucket_arn], Condition = { StringLikeIfExists = { "s3:prefix" = ["in/*", "img/*"] } } },
    local.item_access,
    { Sid = "PassOn", Action = ["sqs:SendMessage"], Resource = [aws_sqs_queue.this["tag"].arn] },
  ]

  depends_on = [terraform_data.image, aws_ecr_repository_policy.cut]
}

module "tag" {
  source        = "../function"
  function_name = "${var.name}-tag"
  component     = "pipeline"
  handler       = "wardrobe_api.tag.handler"
  zip_path      = var.lambda_zip_path
  memory        = 512
  timeout       = local.queues.tag.timeout
  boundary_arn  = var.boundary_arn
  environment = {
    TABLE_NAME   = var.table_name
    MEDIA_BUCKET = var.media_bucket
    TAG_MODEL_ID = var.tag_model_id
    APP_VERSION  = var.app_version
  }
  statements = [
    { Sid = "Consume", Action = local.consume, Resource = [aws_sqs_queue.this["tag"].arn] },
    { Sid = "ReadCutouts", Action = ["s3:GetObject"], Resource = ["${var.media_bucket_arn}/img/*"] },
    local.item_access,
    { Sid = "ModelProfile", Action = ["bedrock:InvokeModel"], Resource = [local.profile_arn] },
    {
      Sid       = "ModelThroughProfile"
      Action    = ["bedrock:InvokeModel"]
      Resource  = [local.model_arn]
      Condition = { StringEquals = { "bedrock:InferenceProfileArn" = local.profile_arn } }
    },
    # Converse also checks InvokeModel on the project the call runs in; the app uses the default one.
    { Sid = "ModelProject", Action = ["bedrock:InvokeModel"], Resource = ["arn:aws:bedrock:${var.region}:${var.account_id}:project/default"] },
  ]
}
