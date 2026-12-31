variable "name" { type = string }
variable "region" { type = string }
variable "account_id" { type = string }
variable "lambda_zip_path" { type = string }
variable "boundary_arn" { type = string }
variable "app_version" { type = string }
variable "table_name" { type = string }
variable "table_arn" { type = string }
variable "media_bucket" { type = string }
variable "media_bucket_arn" { type = string }
variable "tag_model_id" { type = string }

variable "cut_image_tag" {
  type        = string
  description = "Tag of the cut image in ECR; deploy.yml derives it from the image's sources."
}
