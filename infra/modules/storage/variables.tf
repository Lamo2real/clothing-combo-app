variable "name" { type = string }

variable "distribution_arn" {
  type        = string
  description = "The CloudFront distribution allowed to read the buckets."
}

variable "app_origin" {
  type        = string
  description = "https://<distribution domain>, the only origin that may upload."
}
