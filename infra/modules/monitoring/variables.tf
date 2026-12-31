variable "name" { type = string }
variable "project" { type = string }
variable "account_id" { type = string }
variable "function_names" {
  type        = map(string)
  description = "Functions whose every error raises an alarm. Sign-up is not one: it has its own."
}
variable "signup_function_name" { type = string }
variable "queue_names" { type = map(string) }
variable "dlq_names" { type = map(string) }
variable "api_id" { type = string }

variable "alarm_email" {
  type      = string
  default   = ""
  sensitive = true
}
