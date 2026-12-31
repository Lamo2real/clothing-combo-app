mock_provider "aws" {}

variables {
  name = "wardrobe-test"
}

run "named_for_this_app" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_api.http.name == "wardrobe-test-http" && aws_apigatewayv2_api.http.protocol_type == "HTTP"
    error_message = "The deploy role knows the API by its wardrobe-prod name while creating it."
  }

  assert {
    condition     = length(coalesce(aws_apigatewayv2_api.http.tags, {})) == 0
    error_message = "The API carries no tags: the deploy role cannot tag one."
  }

  assert {
    condition     = length(aws_apigatewayv2_api.http.cors_configuration) == 0
    error_message = "Same origin through CloudFront: no CORS."
  }
}
