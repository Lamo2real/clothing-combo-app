variable "function_name" { type = string }
variable "component" { type = string }
variable "memory" { type = number }
variable "timeout" { type = number }
variable "environment" { type = map(string) }

variable "statements" {
  type        = any
  description = "IAM statements (Sid, Action, Resource, optional Condition) on top of writing this function's own logs."
}

variable "boundary_arn" {
  type        = string
  description = "Permissions boundary from infra/bootstrap. The deploy role can only create roles that carry it."
}

variable "handler" {
  type    = string
  default = ""
}

variable "zip_path" {
  type    = string
  default = ""
}

variable "image_uri" {
  type    = string
  default = ""
}

variable "log_retention_days" {
  type    = number
  default = 14
}
