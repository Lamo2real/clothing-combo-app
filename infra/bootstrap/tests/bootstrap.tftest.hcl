mock_provider "aws" {
  override_during = plan

  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
  mock_resource "aws_iam_policy" {
    defaults = { arn = "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::wardrobe-prod-tfstate-0a1b2c3d" }
  }
}

mock_provider "random" {
  override_during = plan

  mock_resource "random_id" {
    defaults = { hex = "0a1b2c3d" }
  }
}

variables {
  github_repository               = "example/app"
  github_immutable_subject_prefix = "repo:example@1/app@2"
  protected_resource_arns         = []
  own_resources                   = { distribution_ids = [], api_ids = [], origin_access_control_ids = [], response_headers_policy_ids = [] }
}

run "trust_is_this_main_branch_only" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role.deploy.assume_role_policy).Statement[0].Condition == {
      StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        "token.actions.githubusercontent.com:sub" = ["repo:example/app:ref:refs/heads/main", "repo:example@1/app@2:ref:refs/heads/main"]
      }
    }
    error_message = "Both subject formats of this repository's main branch, matched exactly."
  }

  assert {
    condition     = length(regexall("resource \"aws_iam_openid_connect_provider\"", file("main.tf"))) == 0 && data.aws_iam_openid_connect_provider.github.url == "https://token.actions.githubusercontent.com"
    error_message = "The OIDC provider is looked up, never created."
  }

  assert {
    condition     = !startswith(aws_iam_role.deploy.name, "wardrobe-prod-")
    error_message = "The deploy role is outside the roles it can manage."
  }
}

run "permissions_are_scoped" {
  command = plan

  assert {
    condition     = length(regexall("PowerUserAccess\"|AdministratorAccess", file("permissions.tf"))) == 0 && length(aws_iam_role_policy_attachment.deploy) == 5 && length(aws_iam_role_policy_attachment.protected) == 0
    error_message = "No broad AWS managed policy."
  }

  # "*" only where IAM has no resource scope, or where a condition narrows it.
  assert {
    condition = alltrue(flatten([
      for p in aws_iam_policy.deploy : [
        for s in jsondecode(p.policy).Statement :
        s.Effect == "Deny" || !contains(flatten([s.Resource]), "*") || contains([
          "ImageLogin", "ParameterList", "QueueTriggers", "TriggerRead", "LogGroupList", "NewDistribution", "EdgeCreate",
          "EdgeRead", "NewUserPool", "AlarmList",
        ], s.Sid)
      ]
    ]))
    error_message = "A new statement may not use a wildcard resource."
  }

  assert {
    condition = alltrue(flatten([
      for p in aws_iam_policy.deploy : [
        for s in jsondecode(p.policy).Statement :
        s.Effect == "Deny" || !anytrue([for a in flatten([s.Action]) : a == "*" || startswith(a, "iam:") && strcontains(a, "*")])
      ]
    ]))
    error_message = "No allow of every action."
  }

  assert {
    condition = alltrue([
      for s in jsondecode(aws_iam_policy.deploy["iam"].policy).Statement :
      s.Effect == "Deny" || alltrue([for r in s.Resource : r == "arn:aws:iam::123456789012:role/wardrobe-prod-*"])
    ])
    error_message = "IAM only on wardrobe-prod roles."
  }

  assert {
    condition = alltrue(flatten([
      for s in jsondecode(aws_iam_policy.deploy["iam"].policy).Statement : [
        for a in flatten([s.Action]) :
        !contains(["iam:CreateRole", "iam:PutRolePolicy", "iam:AttachRolePolicy", "iam:PutRolePermissionsBoundary"], a) ||
        try(s.Condition.StringEquals["iam:PermissionsBoundary"], "") == "arn:aws:iam::123456789012:policy/wardrobe-prod-role-boundary"
      ]
    ]))
    error_message = "Permissions are granted only to roles that carry the boundary."
  }

  assert {
    condition = anytrue([
      for s in jsondecode(aws_iam_policy.deploy["data"].policy).Statement :
      s.Sid == "NoPhotos" && s.Effect == "Deny" && s.Resource == ["arn:aws:s3:::wardrobe-prod-media-*/*"]
    ])
    error_message = "The deploy role never touches photos."
  }

  assert {
    condition = alltrue(flatten([
      for p in aws_iam_policy.deploy : [
        for s in jsondecode(p.policy).Statement : [
          for a in flatten([s.Action]) : s.Effect == "Deny" || !contains(["dynamodb:DeleteTable", "cognito-idp:DeleteUserPool", "dynamodb:GetItem", "dynamodb:Scan", "cognito-idp:ListUsers"], a)
        ]
      ]
    ]))
    error_message = "The role cannot delete the table or the user pool, or read users and items."
  }

  assert {
    condition     = alltrue([for p in aws_iam_policy.deploy : length(p.policy) <= 6144]) && length(aws_iam_policy.boundary.policy) <= 6144
    error_message = "Each policy fits IAM's managed policy size limit."
  }
}

run "boundary_stays_inside_the_stack" {
  command = plan

  assert {
    condition = alltrue(flatten([
      for s in jsondecode(aws_iam_policy.boundary.policy).Statement : [
        for r in flatten([s.Resource]) : s.Effect == "Deny" || strcontains(r, "wardrobe-prod") || s.Sid == "OwnUserPool" || s.Sid == "TaggingModel"
      ]
    ]))
    error_message = "The boundary only reaches wardrobe-prod resources, its tagged user pool and the tagging model."
  }

  assert {
    condition = alltrue(flatten([
      for s in jsondecode(aws_iam_policy.boundary.policy).Statement : [
        for a in flatten([s.Action]) : s.Effect == "Deny" || !startswith(a, "iam:") && !endswith(a, "*")
      ]
    ]))
    error_message = "No IAM and no action wildcards inside the boundary."
  }
}

run "state_bucket" {
  command = plan

  assert {
    condition     = aws_s3_bucket_public_access_block.state.block_public_acls && aws_s3_bucket_public_access_block.state.block_public_policy && aws_s3_bucket_public_access_block.state.ignore_public_acls && aws_s3_bucket_public_access_block.state.restrict_public_buckets
    error_message = "The state bucket blocks all public access."
  }

  assert {
    condition     = aws_s3_bucket_versioning.state.versioning_configuration[0].status == "Enabled" && length(regexall("(?s)resource \"aws_s3_bucket\" \"state\".*?prevent_destroy = true", file("main.tf"))) == 1
    error_message = "State is versioned and never destroyed."
  }
}

run "nothing_can_adopt_or_change_another_apps_resource" {
  command = plan

  assert {
    condition = alltrue(flatten([
      for p in aws_iam_policy.deploy : [
        for s in jsondecode(p.policy).Statement : [
          for a in flatten([s.Action]) : s.Effect == "Deny" || !contains([
            "cloudfront:UpdatePublicKey", "cloudfront:DeletePublicKey", "cloudfront:UpdateKeyGroup", "cloudfront:DeleteKeyGroup",
            "cloudfront:UpdateOriginAccessControl", "cloudfront:DeleteOriginAccessControl",
            "cloudfront:UpdateResponseHeadersPolicy", "cloudfront:DeleteResponseHeadersPolicy", "lambda:TagResource",
          ], a)
        ]
      ]
    ]))
    error_message = "Before the first deploy nothing that cannot be scoped may be changed or deleted, and no trigger is tagged."
  }

  # The evaluation against other apps' resources is scripts/check-iam-policies.sh.
  assert {
    condition     = contains([for s in jsondecode(aws_iam_policy.deploy["compute"].policy).Statement : s.Sid], "NewApi") && contains([for s in jsondecode(aws_iam_policy.deploy["edge"].policy).Statement : s.Sid], "TagNewDistribution")
    error_message = "The first deploy can create the API and the distribution."
  }
}

run "after_the_first_deploy" {
  command = plan

  variables {
    own_resources = {
      distribution_ids            = ["EOWNDISTRIB1"]
      api_ids                     = ["ownapi1234"]
      origin_access_control_ids   = ["EOWNACCESS01"]
      response_headers_policy_ids = ["11111111-1111-1111-1111-111111111111"]
    }
  }

  assert {
    condition = length(setintersection(
      flatten([for p in aws_iam_policy.deploy : [for s in jsondecode(p.policy).Statement : s.Sid]]),
      ["NewApi", "NewApiParts", "TagNewDistribution"],
    )) == 0
    error_message = "Once this stack has them, nothing untagged or unnamed can be adopted."
  }

  assert {
    condition = [for s in jsondecode(aws_iam_policy.deploy["compute"].policy).Statement : s.Resource if s.Sid == "OwnApi"] == [[
      "arn:aws:apigateway:eu-north-1::/apis/ownapi1234", "arn:aws:apigateway:eu-north-1::/apis/ownapi1234/*",
    ]]
    error_message = "Only this stack's API."
  }

  assert {
    condition     = alltrue([for p in aws_iam_policy.deploy : length(p.policy) <= 6144])
    error_message = "Each policy fits IAM's managed policy size limit."
  }
}

run "other_apps_are_denied" {
  command = plan

  variables {
    protected_resource_arns = [
      "arn:aws:apigateway:eu-north-1::/apis/otherapi99",
      "arn:aws:cloudfront::123456789012:origin-access-control/EOTHER000001",
    ]
  }

  assert {
    condition = jsondecode(aws_iam_policy.protected[0].policy).Statement[0].Effect == "Deny" && toset(jsondecode(aws_iam_policy.protected[0].policy).Statement[0].Resource) == toset([
      "arn:aws:apigateway:eu-north-1::/apis/otherapi99",
      "arn:aws:apigateway:eu-north-1::/apis/otherapi99/*",
      "arn:aws:apigateway:eu-north-1::/tags/*otherapi99*",
      "arn:aws:cloudfront::123456789012:origin-access-control/EOTHER000001",
    ])
    error_message = "Listed resources of other apps, with their parts and tags, are explicitly denied."
  }

  assert {
    condition     = length(aws_iam_role_policy_attachment.protected) == 1
    error_message = "The deny is attached to the deploy role."
  }
}

run "a_long_list_is_split" {
  command = plan

  variables {
    protected_resource_arns = [for i in range(100) : "arn:aws:apigateway:eu-north-1::/apis/otherapi${i}"]
  }

  # An API counts as three ARNs, so this is the most the list can grow to.
  assert {
    condition     = length(aws_iam_role_policy_attachment.deploy) + length(aws_iam_role_policy_attachment.protected) <= 10
    error_message = "The fullest list still fits within IAM's ten managed policies per role."
  }

  assert {
    condition     = length(aws_iam_policy.protected) == 5 && alltrue([for p in aws_iam_policy.protected : length(p.policy) <= 6144]) && length(distinct(flatten([for p in aws_iam_policy.protected : jsondecode(p.policy).Statement[0].Resource]))) == 300
    error_message = "Every ARN of the fullest list is denied, in five policies that each fit."
  }
}

# Response headers policies have the longest ARNs the inventory writes.
run "the_longest_arns_still_fit" {
  command = plan

  variables {
    protected_resource_arns = [for i in range(100) : format("arn:aws:cloudfront::123456789012:response-headers-policy/00000000-0000-0000-0000-%012d", i)]
  }

  assert {
    condition     = alltrue([for p in aws_iam_policy.protected : length(p.policy) <= 6144])
    error_message = "A full chunk of the longest ARNs fits IAM's managed policy size limit."
  }
}

run "no_wildcard_in_the_lists" {
  command = plan

  variables {
    protected_resource_arns = ["arn:aws:cloudfront::123456789012:distribution/*"]
    own_resources           = { distribution_ids = [], api_ids = ["*"], origin_access_control_ids = [], response_headers_policy_ids = [] }
  }

  expect_failures = [var.protected_resource_arns, var.own_resources]
}

run "no_wildcard_subject" {
  command = plan

  variables {
    github_repository = "example/*"
  }

  expect_failures = [var.github_repository]
}
