mock_provider "aws" {
  override_during = plan

  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::wardrobe-test-bucket" }
  }
}

mock_provider "random" {
  override_during = plan

  mock_resource "random_id" {
    defaults = { hex = "0a1b2c3d" }
  }
}

variables {
  name             = "wardrobe-test"
  distribution_arn = "arn:aws:cloudfront::123456789012:distribution/TEST"
  app_origin       = "https://app.example.test"
}

run "private_buckets" {
  command = plan

  assert {
    condition = length(aws_s3_bucket_public_access_block.this) == 2 && alltrue([
      for b in aws_s3_bucket_public_access_block.this :
      b.block_public_acls && b.block_public_policy && b.ignore_public_acls && b.restrict_public_buckets
    ])
    error_message = "Both buckets block all public access."
  }

  assert {
    condition     = length(aws_s3_bucket.this) == 2 && length(regexall("(?s)resource \"aws_s3_bucket\" \"this\".*?prevent_destroy = true", file("main.tf"))) == 1
    error_message = "The buckets have prevent_destroy."
  }

  assert {
    condition     = aws_s3_bucket.this["media"].bucket == "wardrobe-test-media-0a1b2c3d"
    error_message = "Bucket names carry the prefix and a random suffix, never the account id."
  }

  assert {
    condition = [
      for s in jsondecode(aws_s3_bucket_policy.this["media"].policy).Statement : s.Resource if s.Effect == "Allow"
    ] == ["arn:aws:s3:::wardrobe-test-bucket/img/*"]
    error_message = "CloudFront reads only img/ of the media bucket; originals are never served."
  }

  assert {
    condition = [
      for s in jsondecode(aws_s3_bucket_policy.this["web"].policy).Statement : s.Action if s.Effect == "Allow"
    ] == ["s3:GetObject", "s3:ListBucket"]
    error_message = "A missing web file answers 404; only the web bucket grants that."
  }

  assert {
    condition = alltrue([
      for p in aws_s3_bucket_policy.this : alltrue([
        for s in jsondecode(p.policy).Statement :
        s.Effect == "Deny" || s.Condition.StringEquals["AWS:SourceArn"] == var.distribution_arn
      ])
    ])
    error_message = "Only this distribution may read."
  }

  assert {
    condition = anytrue([
      for r in aws_s3_bucket_lifecycle_configuration.media.rule :
      r.filter[0].prefix == "export/" && r.expiration[0].days == 1
    ])
    error_message = "Exports are deleted after 1 day."
  }

  assert {
    condition     = one(aws_s3_bucket_cors_configuration.media.cors_rule).allowed_methods == toset(["POST"]) && one(aws_s3_bucket_cors_configuration.media.cors_rule).allowed_origins == toset([var.app_origin])
    error_message = "CORS allows only the app's upload POST."
  }
}
