# What the deploy role may do: manage wardrobe-prod resources, by name where the service allows it, by the Project
# tag where ids are random and the service has tag conditions, and by this stack's own ids where it has neither. It
# never reads or writes user data (table items, photos, queue messages, the user list) and never deletes the table, the
# user pool or a bucket. Five managed policies, because of IAM's size limit, plus the denies for other apps.
#
# Which condition keys each action has is from the AWS service authorization reference. What it means here:
# - A tag condition cannot tell a resource that is being created from an old one that was never tagged. So anything that
#   could adopt an untagged resource is allowed only while this stack has no such resource of its own (var.own_resources,
#   from scripts/bootstrap-inventory.sh), and every other app's resource found then is denied by name.
# - CloudFront public keys and key groups have no resource scope at all, so the role can create and read them but never
#   change or delete one.
# - scripts/check-iam-policies.sh evaluates these statements against other apps' resources.
locals {
  tagged     = { StringEquals = { "aws:ResourceTag/Project" = local.project } }
  tagging    = { StringEquals = { "aws:RequestTag/Project" = local.project } }
  roles      = "arn:aws:iam::${local.account_id}:role/${local.prefix}-*"
  functions  = "arn:aws:lambda:${local.arn}:function:${local.prefix}-*"
  buckets    = "arn:aws:s3:::${local.prefix}-*"
  topics     = "arn:aws:sns:${local.arn}:${local.prefix}-*"
  apigw      = "arn:aws:apigateway:${var.region}::"
  cloudfront = "arn:aws:cloudfront::${local.account_id}"

  # True until the inventory finds this stack's own resource: the first deploy, when it has to be created.
  no_distribution = length(var.own_resources.distribution_ids) == 0
  no_api          = length(var.own_resources.api_ids) == 0

  api_actions  = ["apigateway:GET", "apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE", "apigateway:TagResource", "apigateway:UntagResource"]
  own_api_arns = flatten([for id in var.own_resources.api_ids : ["${local.apigw}/apis/${id}", "${local.apigw}/apis/${id}/*"]])

  data_statements = [
    { Sid = "OwnBuckets", Effect = "Allow", Action = "s3:*", Resource = [local.buckets] },
    { Sid = "KeepBuckets", Effect = "Deny", Action = "s3:DeleteBucket", Resource = [local.buckets] },
    {
      Sid      = "NoPhotos"
      Effect   = "Deny"
      Action   = ["s3:GetObject*", "s3:PutObject*", "s3:DeleteObject*", "s3:RestoreObject"]
      Resource = ["arn:aws:s3:::${local.prefix}-media-*/*"]
    },
    {
      Sid      = "StateBucketStaysAsItIs"
      Effect   = "Deny"
      Action   = ["s3:PutBucket*", "s3:DeleteBucketPolicy", "s3:PutEncryptionConfiguration", "s3:PutLifecycleConfiguration", "s3:PutReplicationConfiguration", "s3:DeleteObjectVersion"]
      Resource = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"]
    },
    {
      Sid    = "Table"
      Effect = "Allow"
      Action = [
        "dynamodb:CreateTable", "dynamodb:UpdateTable", "dynamodb:DescribeTable", "dynamodb:DescribeContinuousBackups",
        "dynamodb:UpdateContinuousBackups", "dynamodb:DescribeTimeToLive", "dynamodb:UpdateTimeToLive",
        "dynamodb:DescribeContributorInsights", "dynamodb:DescribeKinesisStreamingDestination",
        "dynamodb:GetResourcePolicy", "dynamodb:ListTagsOfResource", "dynamodb:TagResource", "dynamodb:UntagResource",
      ]
      Resource = ["arn:aws:dynamodb:${local.arn}:table/${local.prefix}-*"]
    },
    {
      Sid      = "Queues"
      Effect   = "Allow"
      Action   = ["sqs:CreateQueue", "sqs:DeleteQueue", "sqs:GetQueueAttributes", "sqs:SetQueueAttributes", "sqs:GetQueueUrl", "sqs:ListQueueTags", "sqs:TagQueue", "sqs:UntagQueue"]
      Resource = ["arn:aws:sqs:${local.arn}:${local.prefix}-*"]
    },
    { Sid = "Images", Effect = "Allow", Action = "ecr:*", Resource = ["arn:aws:ecr:${local.arn}:repository/${local.prefix}-*"] },
    { Sid = "ImageLogin", Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
    {
      Sid      = "Parameters"
      Effect   = "Allow"
      Action   = ["ssm:PutParameter", "ssm:GetParameter", "ssm:GetParameters", "ssm:AddTagsToResource", "ssm:RemoveTagsFromResource", "ssm:ListTagsForResource"]
      Resource = ["arn:aws:ssm:${local.arn}:parameter/${local.prefix}/*"]
    },
    # No resource scope exists for this list call. It shows parameter names, never values.
    { Sid = "ParameterList", Effect = "Allow", Action = "ssm:DescribeParameters", Resource = "*" },
  ]

  compute_statements = [
    { Sid = "OwnFunctions", Effect = "Allow", Action = "lambda:*", Resource = [local.functions] },
    { Sid = "NeverRunThem", Effect = "Deny", Action = ["lambda:InvokeFunction", "lambda:InvokeFunctionUrl", "lambda:InvokeAsync"], Resource = [local.functions] },
    # The mappings carry no tags (modules/pipeline), so the role needs no lambda:TagResource on them at all: that
    # action has no condition that could keep it off another app's mapping.
    {
      Sid       = "QueueTriggers"
      Effect    = "Allow"
      Action    = ["lambda:CreateEventSourceMapping", "lambda:UpdateEventSourceMapping", "lambda:DeleteEventSourceMapping"]
      Resource  = "*"
      Condition = { ArnLike = { "lambda:FunctionArn" = local.functions } }
    },
    { Sid = "TriggerRead", Effect = "Allow", Action = ["lambda:GetEventSourceMapping", "lambda:ListEventSourceMappings", "lambda:ListTags"], Resource = "*" },
    {
      Sid    = "LogGroups"
      Effect = "Allow"
      Action = [
        "logs:CreateLogGroup", "logs:DeleteLogGroup", "logs:PutRetentionPolicy", "logs:DeleteRetentionPolicy", "logs:TagResource", "logs:UntagResource",
        "logs:ListTagsForResource", "logs:PutMetricFilter", "logs:DeleteMetricFilter", "logs:DescribeMetricFilters",
      ]
      Resource = ["arn:aws:logs:${local.arn}:log-group:/aws/lambda/${local.prefix}-*"]
    },
    { Sid = "LogGroupList", Effect = "Allow", Action = "logs:DescribeLogGroups", Resource = "*" },
  ]

  # The HTTP API is told apart by its name when it is created, and by its id afterwards. It carries no tags: tagging an
  # API goes through /tags/*, where IAM has no condition on the API being tagged. Its stage is tagged, for the budget.
  api_statements = concat(
    [for s in [{ Sid = "OwnApi", Effect = "Allow", Action = local.api_actions, Resource = local.own_api_arns }] : s if !local.no_api],
    [for s in [{ Sid = "OwnApiTags", Effect = "Allow", Action = local.api_actions, Resource = [for id in var.own_resources.api_ids : "${local.apigw}/tags/*${id}*"] }] : s if !local.no_api],
    [for s in [{
      Sid       = "NewApi"
      Effect    = "Allow"
      Action    = "apigateway:POST"
      Resource  = "${local.apigw}/apis"
      Condition = { StringLike = { "apigateway:Request/ApiName" = "${local.prefix}-*" } }
    }] : s if local.no_api],
    # Routes, integrations and the stage have no tags or names to check, and their API's id is not known yet.
    [for s in [{
      Sid       = "NewApiParts"
      Effect    = "Allow"
      Action    = local.api_actions
      Resource  = "${local.apigw}/apis/*"
      Condition = { StringLikeIfExists = { "apigateway:Resource/ApiName" = "${local.prefix}-*" } }
    }] : s if local.no_api],
    [
      {
        Sid      = "NotOtherProjectsApis"
        Effect   = "Deny"
        Action   = "apigateway:*"
        Resource = "*"
        Condition = {
          Null            = { "aws:ResourceTag/Project" = "false" }
          StringNotEquals = { "aws:ResourceTag/Project" = local.project }
        }
      },
      {
        Sid      = "NotOtherNamesApis"
        Effect   = "Deny"
        Action   = "apigateway:*"
        Resource = "*"
        Condition = {
          Null          = { "apigateway:Resource/ApiName" = "false" }
          StringNotLike = { "apigateway:Resource/ApiName" = "${local.prefix}-*" }
        }
      },
    ],
  )

  iam_statements = [
    {
      Sid    = "StackRoles"
      Effect = "Allow"
      Action = [
        "iam:GetRole", "iam:UpdateRole", "iam:DeleteRole", "iam:UpdateAssumeRolePolicy", "iam:TagRole", "iam:UntagRole",
        "iam:GetRolePolicy", "iam:DeleteRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies",
        "iam:ListInstanceProfilesForRole",
      ]
      Resource = [local.roles]
    },
    {
      Sid       = "GrantOnlyWithinTheBoundary"
      Effect    = "Allow"
      Action    = ["iam:CreateRole", "iam:PutRolePolicy", "iam:PutRolePermissionsBoundary"]
      Resource  = [local.roles]
      Condition = { StringEquals = { "iam:PermissionsBoundary" = aws_iam_policy.boundary.arn } }
    },
    {
      Sid       = "PassRolesToLambdaOnly"
      Effect    = "Allow"
      Action    = "iam:PassRole"
      Resource  = [local.roles]
      Condition = { StringEquals = { "iam:PassedToService" = "lambda.amazonaws.com" } }
    },
    { Sid = "KeepTheBoundary", Effect = "Deny", Action = "iam:DeleteRolePermissionsBoundary", Resource = [local.roles] },
    {
      Sid      = "BoundaryIsReadOnly"
      Effect   = "Deny"
      Action   = ["iam:CreatePolicyVersion", "iam:DeletePolicy", "iam:DeletePolicyVersion", "iam:SetDefaultPolicyVersion"]
      Resource = [aws_iam_policy.boundary.arn]
    },
  ]

  edge_statements = concat(
    [
      { Sid = "NewDistribution", Effect = "Allow", Action = "cloudfront:CreateDistribution", Resource = "*", Condition = local.tagging },
      {
        Sid       = "OwnDistribution"
        Effect    = "Allow"
        Action    = ["cloudfront:GetDistribution", "cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution", "cloudfront:DeleteDistribution", "cloudfront:TagResource", "cloudfront:UntagResource", "cloudfront:ListTagsForResource", "cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"]
        Resource  = "${local.cloudfront}:distribution/*"
        Condition = local.tagged
      },
      # Everything but TagResource, which the tag-on-create of a new distribution needs while it has no tag yet.
      {
        Sid       = "NotOtherDistributions"
        Effect    = "Deny"
        Action    = ["cloudfront:GetDistribution", "cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution", "cloudfront:DeleteDistribution", "cloudfront:UntagResource", "cloudfront:CreateInvalidation"]
        Resource  = "${local.cloudfront}:distribution/*"
        Condition = { StringNotEquals = { "aws:ResourceTag/Project" = local.project } }
      },
    ],
    [for s in [{
      Sid      = "TagNewDistribution"
      Effect   = "Allow"
      Action   = "cloudfront:TagResource"
      Resource = "${local.cloudfront}:distribution/*"
      Condition = {
        StringEquals         = { "aws:RequestTag/Project" = local.project }
        StringEqualsIfExists = { "aws:ResourceTag/Project" = local.project }
      }
    }] : s if local.no_distribution],
    [
      {
        Sid      = "OwnEdgeFunction"
        Effect   = "Allow"
        Action   = ["cloudfront:DescribeFunction", "cloudfront:GetFunction", "cloudfront:UpdateFunction", "cloudfront:PublishFunction", "cloudfront:DeleteFunction", "cloudfront:ListTagsForResource", "cloudfront:TagResource", "cloudfront:UntagResource"]
        Resource = "${local.cloudfront}:function/${local.prefix}-*"
      },
      # Creating makes something new and cannot touch what exists. IAM has no resource scope for these.
      {
        Sid      = "EdgeCreate"
        Effect   = "Allow"
        Action   = ["cloudfront:CreateFunction", "cloudfront:CreateOriginAccessControl", "cloudfront:CreatePublicKey", "cloudfront:CreateKeyGroup", "cloudfront:CreateResponseHeadersPolicy"]
        Resource = "*"
      },
      # Ids are unknown until created, so reads are not scoped. None of these holds a secret.
      {
        Sid      = "EdgeRead"
        Effect   = "Allow"
        Action   = ["cloudfront:GetOriginAccessControl", "cloudfront:GetPublicKey", "cloudfront:GetKeyGroup", "cloudfront:GetResponseHeadersPolicy"]
        Resource = "*"
      },
    ],
    [for s in [{
      Sid      = "OwnAccessControl"
      Effect   = "Allow"
      Action   = ["cloudfront:UpdateOriginAccessControl", "cloudfront:DeleteOriginAccessControl"]
      Resource = [for id in var.own_resources.origin_access_control_ids : "${local.cloudfront}:origin-access-control/${id}"]
    }] : s if length(var.own_resources.origin_access_control_ids) > 0],
    [for s in [{
      Sid      = "OwnHeaderPolicies"
      Effect   = "Allow"
      Action   = ["cloudfront:UpdateResponseHeadersPolicy", "cloudfront:DeleteResponseHeadersPolicy"]
      Resource = [for id in var.own_resources.response_headers_policy_ids : "${local.cloudfront}:response-headers-policy/${id}"]
    }] : s if length(var.own_resources.response_headers_policy_ids) > 0],
  )

  service_statements = [
    { Sid = "NewUserPool", Effect = "Allow", Action = "cognito-idp:CreateUserPool", Resource = "*", Condition = local.tagging },
    # CreateUserPool tags the new pool, and IAM checks that as TagResource on userpool/*, before there is a pool with a
    # tag. $${*} is a literal asterisk, so this matches no pool that exists.
    { Sid = "TagNewUserPool", Effect = "Allow", Action = "cognito-idp:TagResource", Resource = "arn:aws:cognito-idp:${local.arn}:userpool/$${*}", Condition = local.tagging },
    {
      Sid    = "OwnUserPool"
      Effect = "Allow"
      Action = [
        "cognito-idp:DescribeUserPool", "cognito-idp:UpdateUserPool", "cognito-idp:GetUserPoolMfaConfig",
        "cognito-idp:SetUserPoolMfaConfig", "cognito-idp:CreateUserPoolClient", "cognito-idp:DescribeUserPoolClient",
        "cognito-idp:UpdateUserPoolClient", "cognito-idp:DeleteUserPoolClient", "cognito-idp:CreateGroup",
        "cognito-idp:GetGroup", "cognito-idp:UpdateGroup", "cognito-idp:DeleteGroup", "cognito-idp:TagResource",
        "cognito-idp:UntagResource", "cognito-idp:ListTagsForResource",
      ]
      Resource  = "arn:aws:cognito-idp:${local.arn}:userpool/*"
      Condition = local.tagged
    },
    # Every pool id is region_xxxx. The underscore keeps this off the userpool/* of TagNewUserPool.
    {
      Sid       = "NotOtherUserPools"
      Effect    = "Deny"
      Action    = "cognito-idp:*"
      Resource  = "arn:aws:cognito-idp:*:*:userpool/*_*"
      Condition = { StringNotEquals = { "aws:ResourceTag/Project" = local.project } }
    },
    {
      Sid    = "AlarmTopic"
      Effect = "Allow"
      Action = [
        "sns:CreateTopic", "sns:DeleteTopic", "sns:GetTopicAttributes", "sns:SetTopicAttributes", "sns:Subscribe", "sns:ListSubscriptionsByTopic",
        "sns:GetSubscriptionAttributes", "sns:Unsubscribe", "sns:ListTagsForResource", "sns:TagResource", "sns:UntagResource",
      ]
      Resource = [local.topics]
    },
    {
      Sid      = "Alarms"
      Effect   = "Allow"
      Action   = ["cloudwatch:PutMetricAlarm", "cloudwatch:DeleteAlarms", "cloudwatch:ListTagsForResource", "cloudwatch:TagResource", "cloudwatch:UntagResource"]
      Resource = "arn:aws:cloudwatch:${local.arn}:alarm:${local.prefix}-*"
    },
    { Sid = "AlarmList", Effect = "Allow", Action = "cloudwatch:DescribeAlarms", Resource = "*" },
    {
      Sid      = "Budget"
      Effect   = "Allow"
      Action   = ["budgets:ViewBudget", "budgets:ModifyBudget", "budgets:ListTagsForResource", "budgets:TagResource", "budgets:UntagResource"]
      Resource = "arn:aws:budgets::${local.account_id}:budget/${local.prefix}-*"
    },
  ]

  deploy_policies = {
    data     = local.data_statements
    compute  = concat(local.compute_statements, local.api_statements)
    iam      = local.iam_statements
    edge     = local.edge_statements
    services = local.service_statements
  }

  # Other apps' resources, denied by name. The inventory gives APIs as one ARN each; their parts and tag paths follow.
  protected_apis = [for a in var.protected_resource_arns : a if startswith(a, "${local.apigw}/apis/")]
  protected_arns = concat(
    var.protected_resource_arns,
    [for a in local.protected_apis : "${a}/*"],
    [for a in local.protected_apis : "${local.apigw}/tags/*${basename(a)}*"],
  )
  # A role takes ten managed policies, and the deploy policies are five. The 100 entries variables.tf allows are at most
  # 300 ARNs (an API is three), so 60 fit the other five. 60 of the longest ARNs are still under the 6144 size limit.
  protected_chunks = chunklist(local.protected_arns, 60)
}

resource "aws_iam_policy" "deploy" {
  for_each = local.deploy_policies
  name     = "${local.prefix}-deploy-${each.key}"
  policy   = jsonencode({ Version = "2012-10-17", Statement = each.value })
}

resource "aws_iam_role_policy_attachment" "deploy" {
  for_each   = local.deploy_policies
  role       = aws_iam_role.deploy.name
  policy_arn = aws_iam_policy.deploy[each.key].arn
}

resource "aws_iam_policy" "protected" {
  count = length(local.protected_chunks)
  name  = "${local.prefix}-deploy-protected-${count.index}"
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Sid = "OtherApps", Effect = "Deny", Action = "*", Resource = local.protected_chunks[count.index] }]
  })
}

resource "aws_iam_role_policy_attachment" "protected" {
  count      = length(local.protected_chunks)
  role       = aws_iam_role.deploy.name
  policy_arn = aws_iam_policy.protected[count.index].arn
}
