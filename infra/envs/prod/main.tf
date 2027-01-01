# Wardrobe, production. Applied only by .github/workflows/deploy.yml on main. The state bucket is passed at init.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws    = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
    random = { source = "hashicorp/random", version = ">= 3.7.0, < 4.0.0" }
    tls    = { source = "hashicorp/tls", version = ">= 4.1.0, < 5.0.0" }
  }
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = local.project
      Environment = "prod"
      ManagedBy   = "terraform"
    }
  }
}

# Without default tags, for the two kinds of resource whose tagging the deploy role cannot be allowed to do: the HTTP
# API and the queue triggers (modules/http_api, modules/triggers).
provider "aws" {
  alias  = "untagged"
  region = var.region
}

data "aws_caller_identity" "me" {}

locals {
  project    = "wardrobe"
  name       = "wardrobe-prod"
  account_id = data.aws_caller_identity.me.account_id
}

module "data" {
  source = "../../modules/data"
  name   = local.name
}

module "storage" {
  source           = "../../modules/storage"
  name             = local.name
  distribution_arn = module.frontend.distribution_arn
  app_origin       = module.frontend.app_origin
}

module "frontend" {
  source            = "../../modules/frontend"
  name              = local.name
  region            = var.region
  web_domain_name   = module.storage.web_domain_name
  media_domain_name = module.storage.media_domain_name
  media_bucket      = module.storage.media_bucket
  api_endpoint      = module.http_api.api_endpoint
}

module "signup" {
  source          = "../../modules/signup"
  name            = local.name
  lambda_zip_path = var.lambda_zip_path
  boundary_arn    = var.role_boundary_arn
  app_version     = var.app_version
  table_name      = module.data.table_name
  table_arn       = module.data.table_arn
}

module "auth" {
  source               = "../../modules/auth"
  name                 = local.name
  signup_function_arn  = module.signup.function_arn
  signup_function_name = module.signup.function_name
  app_origin           = module.frontend.app_origin
}

module "account" {
  source           = "../../modules/account"
  name             = local.name
  lambda_zip_path  = var.lambda_zip_path
  boundary_arn     = var.role_boundary_arn
  app_version      = var.app_version
  table_name       = module.data.table_name
  table_arn        = module.data.table_arn
  media_bucket     = module.storage.media_bucket
  media_bucket_arn = module.storage.media_bucket_arn
  user_pool_id     = module.auth.user_pool_id
  user_pool_arn    = module.auth.user_pool_arn
}

module "pipeline" {
  source           = "../../modules/pipeline"
  name             = local.name
  region           = var.region
  account_id       = local.account_id
  lambda_zip_path  = var.lambda_zip_path
  boundary_arn     = var.role_boundary_arn
  app_version      = var.app_version
  table_name       = module.data.table_name
  table_arn        = module.data.table_arn
  media_bucket     = module.storage.media_bucket
  media_bucket_arn = module.storage.media_bucket_arn
  tag_model_id     = var.tag_model_id
  cut_image_tag    = var.cut_image_tag
}

module "http_api" {
  source    = "../../modules/http_api"
  providers = { aws = aws.untagged }
  name      = local.name
}

module "triggers" {
  source    = "../../modules/triggers"
  providers = { aws = aws.untagged }
  triggers  = module.pipeline.triggers
}

module "api" {
  source                    = "../../modules/api"
  api_id                    = module.http_api.api_id
  api_execution_arn         = module.http_api.execution_arn
  name                      = local.name
  lambda_zip_path           = var.lambda_zip_path
  boundary_arn              = var.role_boundary_arn
  app_version               = var.app_version
  app_origin                = module.frontend.app_origin
  table_name                = module.data.table_name
  table_arn                 = module.data.table_arn
  media_bucket              = module.storage.media_bucket
  media_bucket_arn          = module.storage.media_bucket_arn
  user_pool_id              = module.auth.user_pool_id
  user_pool_arn             = module.auth.user_pool_arn
  jwt_issuer                = module.auth.issuer
  jwt_audience              = module.auth.user_pool_client_id
  account_function_name     = module.account.function_name
  account_function_arn      = module.account.function_arn
  cut_queue_url             = module.pipeline.queue_urls["cut"]
  cut_queue_arn             = module.pipeline.queue_arns["cut"]
  tag_queue_url             = module.pipeline.queue_urls["tag"]
  tag_queue_arn             = module.pipeline.queue_arns["tag"]
  tag_model_id              = var.tag_model_id
  cdn_key_pair_id           = module.frontend.key_pair_id
  cdn_private_key_param     = module.frontend.private_key_param
  cdn_private_key_param_arn = module.frontend.private_key_param_arn
}

module "admin" {
  source                = "../../modules/admin"
  name                  = local.name
  api_id                = module.http_api.api_id
  api_execution_arn     = module.http_api.execution_arn
  authorizer_id         = module.api.authorizer_id
  lambda_zip_path       = var.lambda_zip_path
  boundary_arn          = var.role_boundary_arn
  app_version           = var.app_version
  table_name            = module.data.table_name
  table_arn             = module.data.table_arn
  user_pool_id          = module.auth.user_pool_id
  user_pool_arn         = module.auth.user_pool_arn
  account_function_name = module.account.function_name
  account_function_arn  = module.account.function_arn
}

module "monitoring" {
  source      = "../../modules/monitoring"
  name        = local.name
  project     = local.project
  account_id  = local.account_id
  alarm_email = var.alarm_email
  api_id      = module.http_api.api_id
  function_names = merge(module.pipeline.function_names, {
    api     = module.api.function_name
    account = module.account.function_name
    admin   = module.admin.function_name
  })
  signup_function_name = module.signup.function_name
  queue_names          = module.pipeline.queue_names
  dlq_names            = merge(module.pipeline.dlq_names, { account = module.account.dlq_name })
}
