# The HTTP API itself, apart from the rest of modules/api because envs/prod gives this module a provider without default
# tags. Tagging an API goes through /tags/*, where IAM cannot look at the API being tagged, so the deploy role has no
# such permission: it knows this API by name while creating it and by id afterwards (infra/bootstrap). The stage in
# modules/api is tagged, which is what the budget counts.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

resource "aws_apigatewayv2_api" "http" {
  name          = "${var.name}-http"
  protocol_type = "HTTP"
}
