mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cognito_user_pool" {
    defaults = { arn = "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_TEST", id = "eu-north-1_TEST" }
  }
}

variables {
  name                 = "wardrobe-test"
  signup_function_arn  = "arn:aws:lambda:eu-north-1:123456789012:function:wardrobe-test-signup"
  signup_function_name = "wardrobe-test-signup"
}

run "pool_and_client" {
  command = plan

  assert {
    condition     = aws_cognito_user_pool.this.lambda_config[0].pre_sign_up == var.signup_function_arn && aws_cognito_user_pool.this.lambda_config[0].post_confirmation == var.signup_function_arn
    error_message = "Sign-up always goes through the signup triggers."
  }

  assert {
    condition     = [for a in aws_cognito_user_pool.this.schema : [a.name, a.attribute_data_type, a.mutable]] == [["consent", "String", true]]
    error_message = "The pool has custom:consent from the first apply; PreSignUp refuses a sign-up without it."
  }

  assert {
    condition     = aws_cognito_user_pool.this.deletion_protection == "ACTIVE" && length(regexall("(?s)resource \"aws_cognito_user_pool\" \"this\".*?prevent_destroy = true", file("main.tf"))) == 1
    error_message = "The user pool has deletion protection and prevent_destroy."
  }

  assert {
    condition     = aws_cognito_user_pool_client.web.explicit_auth_flows == toset(["ALLOW_USER_SRP_AUTH"]) && aws_cognito_user_pool_client.web.generate_secret == false
    error_message = "A public client with SRP only."
  }

  assert {
    condition     = aws_lambda_permission.signup.source_arn == "arn:aws:cognito-idp:eu-north-1:123456789012:userpool/eu-north-1_TEST"
    error_message = "Only this pool may call the signup function."
  }
}
