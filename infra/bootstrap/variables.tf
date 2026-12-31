variable "region" {
  type    = string
  default = "eu-north-1"
}

variable "github_repository" {
  type        = string
  description = "owner/name of the repository whose main branch may deploy."
  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Give owner/name, without wildcards."
  }
}

variable "github_immutable_subject_prefix" {
  type        = string
  description = "The repository's immutable OIDC subject prefix, repo:owner@id/name@id (docs/DEPLOYMENT.md)."
  validation {
    condition     = can(regex("^repo:[A-Za-z0-9_.-]+@[0-9]+/[A-Za-z0-9_.-]+@[0-9]+$", var.github_immutable_subject_prefix))
    error_message = "Give repo:owner@ownerid/name@repositoryid, without wildcards."
  }
}

# Both come from scripts/bootstrap-inventory.sh (docs/DEPLOYMENT.md), so neither has a default.
variable "protected_resource_arns" {
  type        = list(string)
  description = "Other apps' CloudFront distributions, origin access controls and response headers policies, HTTP APIs and user pools. The deploy role is denied everything on them."
  validation {
    condition     = alltrue([for a in var.protected_resource_arns : can(regex("^arn:aws:(cloudfront|apigateway|cognito-idp):[^*?]+$", a))])
    error_message = "Give whole ARNs of CloudFront, API Gateway or Cognito resources, without wildcards."
  }
  validation {
    condition     = length(var.protected_resource_arns) <= 100
    error_message = "More than 100 other resources do not fit in the managed policies one role may have."
  }
}

variable "own_resources" {
  type = object({
    distribution_ids            = list(string)
    api_ids                     = list(string)
    origin_access_control_ids   = list(string)
    response_headers_policy_ids = list(string)
  })
  description = "Ids of this stack's own resources. All empty before the first deploy."
  validation {
    condition = alltrue([
      for id in concat(var.own_resources.distribution_ids, var.own_resources.api_ids, var.own_resources.origin_access_control_ids, var.own_resources.response_headers_policy_ids) :
      can(regex("^[A-Za-z0-9-]{6,}$", id))
    ])
    error_message = "Give whole ids, without wildcards."
  }
}
