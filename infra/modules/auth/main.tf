# Cognito: open self sign-up with a verified email, gated by the signup triggers (switch and daily cap). The app signs
# in with SRP; the HTTP API checks the access token.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

resource "aws_cognito_user_pool" "this" {
  name                     = "${var.name}-users"
  deletion_protection      = "ACTIVE"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  user_pool_tier           = "ESSENTIALS" # refresh token rotation needs it

  username_configuration {
    case_sensitive = false
  }

  # custom:consent: the version of the words agreed to, sent with SignUp and checked by PreSignUp. An attribute cannot
  # be changed after the pool exists, so it is here from the first apply.
  schema {
    name                = "consent"
    attribute_data_type = "String"
    mutable             = true
    string_attribute_constraints {
      min_length = 1
      max_length = 32
    }
  }

  admin_create_user_config {
    allow_admin_create_user_only = false # PreSignUp is the gate

    # Someone an admin adds (docs/CONTRACTS.md section 4.5).
    invite_message_template {
      email_subject = "You are invited to Wardrobe"
      email_message = "You have been added to Wardrobe.<br><br>1. Open ${var.app_origin}<br>2. Log in with {username}<br>3. Use this temporary password: {####}<br><br>You then choose your own. It works for 7 days. If you did not expect this, you can ignore it."
      sms_message   = "Your Wardrobe login is {username} and temporary password {####}"
    }
  }

  lambda_config {
    pre_sign_up       = var.signup_function_arn
    post_confirmation = var.signup_function_arn
  }

  # Matches the message the app shows (web/src/data/auth.ts): letters, numbers and a symbol.
  password_policy {
    minimum_length                   = 10
    require_lowercase                = true
    require_uppercase                = false
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 7
  }

  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
    email_subject        = "Your Wardrobe code"
    email_message        = "Your Wardrobe code is {####}. If you did not ask for it, you can ignore this email."
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  tags = { Component = "auth" }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_cognito_user_pool_client" "web" {
  name            = "${var.name}-web"
  user_pool_id    = aws_cognito_user_pool.this.id
  generate_secret = false
  # SRP only. With refresh rotation on, Cognito refuses ALLOW_REFRESH_TOKEN_AUTH.
  explicit_auth_flows           = ["ALLOW_USER_SRP_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true
  access_token_validity         = 15
  id_token_validity             = 15
  refresh_token_validity        = 30
  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
  refresh_token_rotation {
    feature                    = "ENABLED"
    retry_grace_period_seconds = 10
  }
}

resource "aws_cognito_user_group" "admin" {
  name         = "admin"
  user_pool_id = aws_cognito_user_pool.this.id
}

resource "aws_lambda_permission" "signup" {
  statement_id  = "cognito-signup"
  action        = "lambda:InvokeFunction"
  function_name = var.signup_function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.this.arn
}
