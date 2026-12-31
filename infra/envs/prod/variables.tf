variable "region" {
  type    = string
  default = "eu-north-1"
}

variable "role_boundary_arn" {
  type        = string
  description = "infra/bootstrap output role_boundary_arn (repository secret ROLE_BOUNDARY_ARN)."
  validation {
    condition     = can(regex("^arn:aws:iam::[0-9]{12}:policy/wardrobe-prod-role-boundary$", var.role_boundary_arn))
    error_message = "Set ROLE_BOUNDARY_ARN to the bootstrap output role_boundary_arn."
  }
}

variable "lambda_zip_path" {
  type        = string
  description = "The zip of the wardrobe_api package built by deploy.yml."
}

variable "cut_image_tag" {
  type        = string
  description = "Tag of the cut container image, derived from its sources."
}

variable "app_version" {
  type        = string
  description = "Git commit being deployed."
}

variable "tag_model_id" {
  type        = string
  default     = "eu.anthropic.claude-haiku-5-5"
  description = "EU inference profile the tagger calls."
  validation {
    condition     = startswith(var.tag_model_id, "eu.")
    error_message = "Photos are processed in EU regions only: use an eu. inference profile."
  }
}

variable "alarm_email" {
  type        = string
  default     = ""
  sensitive   = true
  description = "Where alarm and budget emails go (repository secret ALARM_EMAIL)."
}
