mock_provider "aws" {}

variables {
  name = "wardrobe-test"
}

run "table_keys_and_protection" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.this.name == "wardrobe-test-data" && aws_dynamodb_table.this.hash_key == "pk" && aws_dynamodb_table.this.range_key == "sk"
    error_message = "The table is <prefix>-data keyed by pk and sk."
  }

  assert {
    condition     = aws_dynamodb_table.this.ttl[0].attribute_name == "ttl" && aws_dynamodb_table.this.point_in_time_recovery[0].enabled
    error_message = "TTL on ttl and point-in-time recovery."
  }

  assert {
    condition     = aws_dynamodb_table.this.deletion_protection_enabled
    error_message = "Deletion protection stays on."
  }

  assert {
    condition     = aws_dynamodb_table.this.name != "" && length(regexall("(?s)resource \"aws_dynamodb_table\" \"this\".*?prevent_destroy = true", file("main.tf"))) == 1
    error_message = "The table has prevent_destroy."
  }
}
