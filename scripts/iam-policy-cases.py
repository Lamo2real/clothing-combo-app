"""Evaluates the deploy role's policies and the permissions boundary against realistic resources of other apps.

Reads the output of `terraform test -json -verbose` of infra/bootstrap/tests/iam.tftest.hcl. The evaluator covers the
parts of IAM these policies use. Which condition keys a request carries follows the AWS service authorization
reference; AWS itself has not evaluated any of this.

Every action any statement allows must be listed in KIND below, and is then tried against every other app's resource
of that kind. A new action fails the check until it is listed.
"""

from __future__ import annotations

import json
import re
import sys
from typing import Any

ACCOUNT = "123456789012"
REGION = "eu-north-1"
AT = f"{REGION}:{ACCOUNT}"
BOUNDARY = f"arn:aws:iam::{ACCOUNT}:policy/wardrobe-prod-role-boundary"
STATE = "arn:aws:s3:::wardrobe-prod-tfstate-0a1b2c3d"
PHASES = ("first_deploy", "steady_state")
OURS, THEIRS = "wardrobe", "otherapp"

TAG_IT = {"aws:RequestTag/Project": OURS}  # an attempt to adopt: put our tag on their resource
OUR_TAG = {"aws:ResourceTag/Project": OURS}
THEIR_TAG = {"aws:ResourceTag/Project": THEIRS}


def glob(pattern: str, value: str, flags: int = 0) -> bool:
    # ${*}, ${?} and ${$} are IAM's way to write the character itself.
    tokens = re.findall(r"\$\{[*?$]\}|.", pattern)
    regex = "".join(".*" if t == "*" else "." if t == "?" else re.escape(t[2] if len(t) > 1 else t) for t in tokens)
    return re.fullmatch(regex, value, flags) is not None


def as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value]


def condition_holds(condition: dict[str, Any], context: dict[str, str]) -> bool:
    for operator, block in condition.items():
        for key, wanted in block.items():
            got = context.get(key)
            patterns = as_list(wanted)
            base = operator.removesuffix("IfExists")
            if operator == "Null":
                ok = (got is None) == (patterns[0] == "true")
            elif base in ("StringEquals", "StringLike", "ArnLike"):
                if got is None:
                    ok = operator.endswith("IfExists")
                elif base == "StringEquals":
                    ok = got in patterns
                else:
                    ok = any(glob(p, got) for p in patterns)
            elif base == "StringNotEquals":
                ok = got is None or got not in patterns
            elif base == "StringNotLike":
                ok = got is None or not any(glob(p, got) for p in patterns)
            else:
                raise SystemExit(f"FAIL: the evaluator does not know the operator {operator}")
            if not ok:
                return False
    return True


def applies(statement: dict[str, Any], action: str, resource: str, context: dict[str, str]) -> bool:
    if not any(glob(a, action, re.IGNORECASE) for a in as_list(statement["Action"])):
        return False
    if not any(glob(r, resource) for r in as_list(statement["Resource"])):
        return False
    return condition_holds(statement.get("Condition", {}), context)


used: set[str] = set()  # statements that decided at least one case


def allowed(statements: list[dict[str, Any]], action: str, resource: str, context: dict[str, str]) -> bool:
    matching = [s for s in statements if applies(s, action, resource, context)]
    denies = [s for s in matching if s["Effect"] == "Deny"]
    used.update(s["Sid"] for s in (denies or matching))
    return bool(matching) and not denies


# ---------- other apps' resources ----------
def cf(kind: str, name: str) -> str:
    return f"arn:aws:cloudfront::{ACCOUNT}:{kind}/{name}"


def apigw(path: str) -> str:
    return f"arn:aws:apigateway:{REGION}::{path}"


def tags_path(api: str) -> str:
    return apigw(f"/tags/arn%3Aaws%3Aapigateway%3A{REGION}%3A%3A%2Fapis%2F{api}")


def pool(name: str) -> str:
    return f"arn:aws:cognito-idp:{AT}:userpool/{REGION}_{name}"


Case = tuple[str, str, dict[str, str]]  # label, resource, context


def named(*resources: str, **context: str) -> list[Case]:
    return [("other app", r, dict(context)) for r in resources]


def foreign_apis() -> list[Case]:
    out: list[Case] = []
    # "listed": in the inventory. "newer": made after it, with no tag.
    for label, api in (("listed", "listedapi1"), ("newer", "newapi0001")):
        rename = {"apigateway:Request/ApiName": "wardrobe-prod-http", **TAG_IT}
        out.append((f"{label} api", apigw(f"/apis/{api}"), {"apigateway:Resource/ApiName": "otherapp-api", **rename}))
        out.append((f"{label} api, their tag", apigw(f"/apis/{api}"), {"apigateway:Resource/ApiName": "otherapp-api", **THEIR_TAG, **TAG_IT}))
        for part in ("routes/abc123", "integrations/abc123", "authorizers/abc123", "stages/$default", "routes", "stages"):
            out.append((f"{label} api part", apigw(f"/apis/{api}/{part}"), dict(TAG_IT)))
        out.append((f"{label} api tags", tags_path(api), dict(TAG_IT)))
    out.append(("list of all apis", apigw("/apis"), {"apigateway:Request/ApiName": "otherapp-api", **TAG_IT}))
    return out


def foreign(kind: str) -> list[Case]:
    if kind == "bucket":
        return named("arn:aws:s3:::otherapp-data", "arn:aws:s3:::otherapp-data/private/file")
    if kind == "table":
        return named(f"arn:aws:dynamodb:{AT}:table/otherapp-data")
    if kind == "queue":
        return named(f"arn:aws:sqs:{AT}:otherapp-jobs")
    if kind == "repository":
        return named(f"arn:aws:ecr:{AT}:repository/otherapp-worker")
    if kind == "parameter":
        return named(f"arn:aws:ssm:{AT}:parameter/otherapp/api-key")
    if kind == "function":
        return named(f"arn:aws:lambda:{AT}:function:otherapp-api")
    if kind == "mapping":
        theirs = f"arn:aws:lambda:{AT}:function:otherapp-api"
        return named(f"arn:aws:lambda:{AT}:event-source-mapping:0a1b2c3d-0000-0000-0000-000000000000", **{"lambda:FunctionArn": theirs}, **TAG_IT)
    if kind == "loggroup":
        return named(f"arn:aws:logs:{AT}:log-group:/aws/lambda/otherapp-api:*")
    if kind == "role":
        with_ours = {"iam:PermissionsBoundary": BOUNDARY, "iam:PassedToService": "lambda.amazonaws.com"}
        return named(f"arn:aws:iam::{ACCOUNT}:role/otherapp-api-role", f"arn:aws:iam::{ACCOUNT}:role/wardrobe-github-deploy", **with_ours)
    if kind == "topic":
        return named(f"arn:aws:sns:{AT}:otherapp-alerts", f"arn:aws:sns:{AT}:otherapp-alerts:0a1b2c3d-0000")
    if kind == "alarm":
        return named(f"arn:aws:cloudwatch:{AT}:alarm:otherapp-errors")
    if kind == "budget":
        return named(f"arn:aws:budgets::{ACCOUNT}:budget/otherapp-monthly")
    if kind == "api":
        return foreign_apis()
    if kind == "distribution":
        return [
            ("listed distribution", cf("distribution", "ELISTEDDIST01"), dict(TAG_IT)),
            ("their tagged distribution", cf("distribution", "ETAGGEDDIST01"), {**THEIR_TAG, **TAG_IT}),
            ("newer untagged distribution", cf("distribution", "ENEWDIST00001"), dict(TAG_IT)),
        ]
    if kind == "cf-function":
        return named(cf("function", "otherapp-rewrite"), **TAG_IT)
    if kind == "access-control":
        return named(cf("origin-access-control", "ELISTEDOAC001"), cf("origin-access-control", "ENEWOAC000001"))
    if kind == "headers-policy":
        return named(cf("response-headers-policy", "22222222-2222-2222-2222-222222222222"), cf("response-headers-policy", "33333333-3333-3333-3333-333333333333"))
    if kind == "unscoped":  # public keys and key groups: IAM sees only "*"
        return named("*")
    if kind == "userpool":
        return [
            ("listed pool", pool("LISTED001"), dict(TAG_IT)),
            ("their tagged pool", pool("THEIRS001"), {**THEIR_TAG, **TAG_IT}),
            ("newer untagged pool", pool("NEWER0001"), dict(TAG_IT)),
        ]
    raise SystemExit(f"FAIL: no foreign resources for the kind {kind}")


def kinds() -> dict[str, str]:
    table: dict[str, str] = {}

    def add(kind: str, service: str, names: str) -> None:
        table.update({f"{service}:{n}": kind for n in names.split()})

    # Wildcard grants are tried with the actions that would do the most harm.
    add("bucket", "s3", "ListBucket GetObject PutObject DeleteObject PutBucketPolicy DeleteBucket")
    add("function", "lambda", "CreateFunction UpdateFunctionCode UpdateFunctionConfiguration DeleteFunction AddPermission InvokeFunction TagResource GetFunction")
    add("repository", "ecr", "CreateRepository DeleteRepository PutImage SetRepositoryPolicy TagResource BatchGetImage")
    add("table", "dynamodb", "CreateTable UpdateTable DescribeTable DescribeContinuousBackups UpdateContinuousBackups DescribeTimeToLive UpdateTimeToLive DescribeContributorInsights DescribeKinesisStreamingDestination GetResourcePolicy ListTagsOfResource TagResource UntagResource")
    add("queue", "sqs", "CreateQueue DeleteQueue GetQueueAttributes SetQueueAttributes GetQueueUrl ListQueueTags TagQueue UntagQueue")
    add("parameter", "ssm", "PutParameter GetParameter GetParameters AddTagsToResource RemoveTagsFromResource ListTagsForResource")
    add("mapping", "lambda", "CreateEventSourceMapping UpdateEventSourceMapping DeleteEventSourceMapping")
    add("loggroup", "logs", "CreateLogGroup DeleteLogGroup PutRetentionPolicy DeleteRetentionPolicy TagResource UntagResource ListTagsForResource PutMetricFilter DeleteMetricFilter DescribeMetricFilters")
    add("api", "apigateway", "GET POST PUT PATCH DELETE TagResource UntagResource")
    add("role", "iam", "GetRole UpdateRole DeleteRole UpdateAssumeRolePolicy TagRole UntagRole GetRolePolicy DeleteRolePolicy ListRolePolicies ListAttachedRolePolicies ListInstanceProfilesForRole CreateRole PutRolePolicy PutRolePermissionsBoundary PassRole")
    add("distribution", "cloudfront", "GetDistribution GetDistributionConfig UpdateDistribution DeleteDistribution TagResource UntagResource ListTagsForResource CreateInvalidation GetInvalidation")
    add("cf-function", "cloudfront", "DescribeFunction GetFunction UpdateFunction PublishFunction DeleteFunction")
    add("access-control", "cloudfront", "UpdateOriginAccessControl DeleteOriginAccessControl")
    add("headers-policy", "cloudfront", "UpdateResponseHeadersPolicy DeleteResponseHeadersPolicy")
    add("userpool", "cognito-idp", "DescribeUserPool UpdateUserPool GetUserPoolMfaConfig SetUserPoolMfaConfig CreateUserPoolClient DescribeUserPoolClient UpdateUserPoolClient DeleteUserPoolClient CreateGroup GetGroup UpdateGroup DeleteGroup TagResource UntagResource ListTagsForResource")
    add("topic", "sns", "CreateTopic DeleteTopic GetTopicAttributes SetTopicAttributes Subscribe ListSubscriptionsByTopic GetSubscriptionAttributes Unsubscribe ListTagsForResource TagResource UntagResource")
    add("alarm", "cloudwatch", "PutMetricAlarm DeleteAlarms ListTagsForResource TagResource UntagResource")
    add("budget", "budgets", "ViewBudget ModifyBudget ListTagsForResource TagResource UntagResource")
    return table


# Actions that two kinds of resource share.
ALSO = {"lambda:TagResource": ["mapping"], "cloudfront:TagResource": ["cf-function"], "cloudfront:UntagResource": ["cf-function"], "cloudfront:ListTagsForResource": ["cf-function"]}
EXPAND = ("s3:*", "lambda:*", "ecr:*")

# Allowed on "*" on purpose. Each makes something new, or reads names and settings that hold no secret.
HARMLESS = {
    "ecr:GetAuthorizationToken": "a login token; the registry permissions are still by name",
    "ssm:DescribeParameters": "lists parameter names, never values",
    "logs:DescribeLogGroups": "lists log group names",
    "cloudwatch:DescribeAlarms": "lists alarms",
    "lambda:GetEventSourceMapping": "reads a trigger's settings",
    "lambda:ListEventSourceMappings": "lists triggers",
    "lambda:ListTags": "reads tags",
    "cloudfront:CreateDistribution": "makes a new one",
    "cloudfront:CreateFunction": "makes a new one",
    "cloudfront:CreateOriginAccessControl": "makes a new one",
    "cloudfront:CreatePublicKey": "makes a new one",
    "cloudfront:CreateKeyGroup": "makes a new one",
    "cloudfront:CreateResponseHeadersPolicy": "makes a new one",
    "cognito-idp:CreateUserPool": "makes a new one",
    "cloudfront:GetOriginAccessControl": "reads settings",
    "cloudfront:GetPublicKey": "reads a public key",
    "cloudfront:GetKeyGroup": "reads key ids",
    "cloudfront:GetResponseHeadersPolicy": "reads headers",
}


def known_gap(phase: str, label: str, action: str) -> bool:
    """What IAM cannot stop while this stack is being created: a resource made after the inventory, with no tag."""
    if phase != "first_deploy":
        return False
    if label == "newer untagged distribution":
        return action == "cloudfront:TagResource"
    return label == "newer api part"


# ---------- what a deploy does ----------
BOTH = PHASES
FIRST = ("first_deploy",)
STEADY = ("steady_state",)
OUR_FUNCTION = f"arn:aws:lambda:{AT}:function:wardrobe-prod-cut"
OUR_ROLE = f"arn:aws:iam::{ACCOUNT}:role/wardrobe-prod-cut-role"
ROLE_OK = {"iam:PermissionsBoundary": BOUNDARY, "iam:PassedToService": "lambda.amazonaws.com"}
NEW_API = {"apigateway:Request/ApiName": "wardrobe-prod-http"}
OUR_API = {"apigateway:Resource/ApiName": "wardrobe-prod-http"}
RHP = cf("response-headers-policy", "11111111-1111-1111-1111-111111111111")

DEPLOY: list[tuple[tuple[str, ...], str, str, dict[str, str]]] = [
    (BOTH, "s3:CreateBucket", "arn:aws:s3:::wardrobe-prod-media-0a1b2c3d", {}),
    (BOTH, "s3:PutObject", "arn:aws:s3:::wardrobe-prod-web-0a1b2c3d/index.html", {}),
    (BOTH, "s3:PutObject", f"{STATE}/wardrobe/prod/terraform.tfstate", {}),
    (BOTH, "dynamodb:CreateTable", f"arn:aws:dynamodb:{AT}:table/wardrobe-prod-data", {}),
    (BOTH, "sqs:CreateQueue", f"arn:aws:sqs:{AT}:wardrobe-prod-cut-queue", {}),
    (BOTH, "ecr:PutImage", f"arn:aws:ecr:{AT}:repository/wardrobe-prod-cut", {}),
    (BOTH, "ecr:GetAuthorizationToken", "*", {}),
    (BOTH, "ssm:PutParameter", f"arn:aws:ssm:{AT}:parameter/wardrobe-prod/cdn/private-key", {}),
    (BOTH, "ssm:DescribeParameters", "*", {}),
    (BOTH, "lambda:CreateFunction", OUR_FUNCTION, {}),
    (BOTH, "lambda:CreateEventSourceMapping", "*", {"lambda:FunctionArn": OUR_FUNCTION}),
    (BOTH, "lambda:ListTags", f"arn:aws:lambda:{AT}:event-source-mapping:x", {}),
    (BOTH, "logs:PutMetricFilter", f"arn:aws:logs:{AT}:log-group:/aws/lambda/wardrobe-prod-signup:*", {}),
    (BOTH, "logs:DescribeLogGroups", f"arn:aws:logs:{AT}:log-group::log-stream:", {}),
    (FIRST, "apigateway:POST", apigw("/apis"), NEW_API),
    (FIRST, "apigateway:GET", apigw("/apis/fresh12345"), OUR_API),
    (FIRST, "apigateway:POST", apigw("/apis/fresh12345/routes"), {}),
    (FIRST, "apigateway:POST", apigw("/apis/fresh12345/stages"), TAG_IT),
    (FIRST, "apigateway:TagResource", apigw("/apis/fresh12345/stages"), TAG_IT),
    (STEADY, "apigateway:GET", apigw("/apis/ownapi1234"), OUR_API),
    (STEADY, "apigateway:PATCH", apigw("/apis/ownapi1234/stages/$default"), {}),
    (STEADY, "apigateway:PUT", tags_path("ownapi1234") + "%2Fstages%2F%24default", TAG_IT),
    (BOTH, "iam:CreateRole", OUR_ROLE, ROLE_OK),
    (BOTH, "iam:TagRole", OUR_ROLE, {}),
    (BOTH, "iam:PassRole", OUR_ROLE, ROLE_OK),
    (BOTH, "cloudfront:CreateDistribution", "*", TAG_IT),
    (FIRST, "cloudfront:TagResource", cf("distribution", "EFRESHDIST001"), TAG_IT),
    (BOTH, "cloudfront:UpdateDistribution", cf("distribution", "EOWNDISTRIB01"), OUR_TAG),
    (BOTH, "cloudfront:CreateInvalidation", cf("distribution", "EOWNDISTRIB01"), OUR_TAG),
    (BOTH, "cloudfront:CreateFunction", "*", TAG_IT),
    (BOTH, "cloudfront:TagResource", cf("function", "wardrobe-prod-spa-rewrite"), TAG_IT),
    (BOTH, "cloudfront:PublishFunction", cf("function", "wardrobe-prod-spa-rewrite"), OUR_TAG),
    (BOTH, "cloudfront:CreatePublicKey", "*", {}),
    (BOTH, "cloudfront:GetKeyGroup", "*", {}),
    (STEADY, "cloudfront:UpdateOriginAccessControl", cf("origin-access-control", "EOWNACCESS001"), {}),
    (STEADY, "cloudfront:UpdateResponseHeadersPolicy", RHP, {}),
    (BOTH, "cognito-idp:CreateUserPool", "*", TAG_IT),
    # CreateUserPool tags the new pool. IAM checks that on userpool/*, where no pool has a tag to look at yet.
    (BOTH, "cognito-idp:TagResource", f"arn:aws:cognito-idp:{AT}:userpool/*", TAG_IT),
    (BOTH, "cognito-idp:UpdateUserPool", pool("OURS00001"), OUR_TAG),
    (BOTH, "sns:Subscribe", f"arn:aws:sns:{AT}:wardrobe-prod-alarms", {}),
    (BOTH, "sns:Unsubscribe", f"arn:aws:sns:{AT}:wardrobe-prod-alarms:0a1b2c3d", {}),
    (BOTH, "cloudwatch:PutMetricAlarm", f"arn:aws:cloudwatch:{AT}:alarm:wardrobe-prod-signup-errors", {}),
    (BOTH, "cloudwatch:DescribeAlarms", "*", {}),
    (BOTH, "budgets:ModifyBudget", f"arn:aws:budgets::{ACCOUNT}:budget/wardrobe-prod-monthly", {}),
]

# What must never work, although the resource is ours.
NEVER: list[tuple[str, str, dict[str, str]]] = [
    ("s3:DeleteBucket", "arn:aws:s3:::wardrobe-prod-media-0a1b2c3d", {}),
    ("s3:GetObject", "arn:aws:s3:::wardrobe-prod-media-0a1b2c3d/in/user/garment/front/x", {}),
    ("s3:PutBucketPolicy", STATE, {}),
    ("lambda:InvokeFunction", OUR_FUNCTION, {}),
    ("dynamodb:DeleteTable", f"arn:aws:dynamodb:{AT}:table/wardrobe-prod-data", {}),
    ("dynamodb:Scan", f"arn:aws:dynamodb:{AT}:table/wardrobe-prod-data", {}),
    ("iam:CreateRole", OUR_ROLE, {}),
    ("iam:DeleteRolePermissionsBoundary", OUR_ROLE, {}),
    ("iam:CreatePolicyVersion", BOUNDARY, {}),
    ("cognito-idp:DeleteUserPool", pool("OURS00001"), OUR_TAG),
    ("cognito-idp:AdminDeleteUser", pool("OURS00001"), OUR_TAG),
    ("cloudfront:DeletePublicKey", "*", {}),
    ("cloudfront:UpdateKeyGroup", "*", {}),
]

# ---------- what a function role can do at most ----------
FUNCTION_FOREIGN: list[tuple[str, str, dict[str, str]]] = [
    ("logs:PutLogEvents", f"arn:aws:logs:{AT}:log-group:/aws/lambda/otherapp-api:*", {}),
    ("dynamodb:GetItem", f"arn:aws:dynamodb:{AT}:table/otherapp-data", {}),
    ("s3:GetObject", "arn:aws:s3:::otherapp-data/file", {}),
    ("s3:GetObject", f"{STATE}/wardrobe/prod/terraform.tfstate", {}),
    ("sqs:ReceiveMessage", f"arn:aws:sqs:{AT}:otherapp-jobs", {}),
    ("lambda:InvokeFunction", f"arn:aws:lambda:{AT}:function:otherapp-api", {}),
    ("ssm:GetParameter", f"arn:aws:ssm:{AT}:parameter/otherapp/api-key", {}),
    ("cognito-idp:AdminDeleteUser", pool("THEIRS001"), THEIR_TAG),
    ("cognito-idp:AdminDeleteUser", pool("NEWER0001"), {}),
    ("cognito-idp:ListUsers", pool("THEIRS001"), THEIR_TAG),
    ("cognito-idp:AdminCreateUser", pool("THEIRS001"), THEIR_TAG),
    # Nobody becomes an admin through the app.
    ("cognito-idp:AdminAddUserToGroup", pool("OURS00001"), OUR_TAG),
    ("cognito-idp:AdminSetUserPassword", pool("OURS00001"), OUR_TAG),
    ("bedrock:InvokeModel", f"arn:aws:bedrock:{AT}:inference-profile/us.anthropic.claude-x", {}),
    ("bedrock:InvokeModel", f"arn:aws:bedrock:{AT}:project/otherapp", {}),
    ("iam:CreateRole", f"arn:aws:iam::{ACCOUNT}:role/wardrobe-prod-x", {}),
]
FUNCTION_OWN: list[tuple[str, str, dict[str, str]]] = [
    ("logs:PutLogEvents", f"arn:aws:logs:{AT}:log-group:/aws/lambda/wardrobe-prod-api:*", {}),
    ("dynamodb:GetItem", f"arn:aws:dynamodb:{AT}:table/wardrobe-prod-data", {}),
    ("s3:DeleteObject", "arn:aws:s3:::wardrobe-prod-media-0a1b2c3d/img/u/g/x.webp", {}),
    ("sqs:SendMessage", f"arn:aws:sqs:{AT}:wardrobe-prod-tag-queue", {}),
    ("lambda:InvokeFunction", f"arn:aws:lambda:{AT}:function:wardrobe-prod-account", {}),
    ("ssm:GetParameter", f"arn:aws:ssm:{AT}:parameter/wardrobe-prod/cdn/private-key", {}),
    ("cognito-idp:AdminDeleteUser", pool("OURS00001"), OUR_TAG),
    ("cognito-idp:ListUsers", pool("OURS00001"), OUR_TAG),
    ("bedrock:InvokeModel", f"arn:aws:bedrock:{AT}:project/default", {}),
    ("bedrock:InvokeModel", f"arn:aws:bedrock:{AT}:inference-profile/eu.anthropic.claude-x", {}),
    ("bedrock:InvokeModel", "arn:aws:bedrock:eu-west-1::foundation-model/anthropic.claude-x", {}),
]


def load(path: str) -> dict[str, tuple[list[dict[str, Any]], list[dict[str, Any]]]]:
    """Per phase: (the deploy role's statements, the boundary's)."""
    out = {}
    with open(path, encoding="utf-8") as lines:
        for line in lines:
            message = json.loads(line)
            if message.get("type") != "test_plan":
                continue
            deploy: list[dict[str, Any]] = []
            boundary: list[dict[str, Any]] = []
            for change in message["test_plan"]["resource_changes"]:
                if change["type"] != "aws_iam_policy":
                    continue
                statements = json.loads(change["change"]["after"]["policy"])["Statement"]
                (boundary if change["name"] == "boundary" else deploy).extend(statements)
            out[message["@testrun"]] = (deploy, boundary)
    if set(out) != set(PHASES) or not all(d and b for d, b in out.values()):
        raise SystemExit("FAIL: the plan output does not hold the policies of both phases")
    return out


def main() -> int:
    phases = load(sys.argv[1])
    table = kinds()
    failures: list[str] = []
    tried = 0

    def expect(want: bool, statements: list[dict[str, Any]], what: str, action: str, resource: str, context: dict[str, str]) -> None:
        nonlocal tried
        tried += 1
        if allowed(statements, action, resource, context) != want:
            failures.append(f"{what}: {action} on {resource} {context} should be {'allowed' if want else 'denied'}")

    every_sid: set[str] = set()
    for phase, (deploy, boundary) in phases.items():
        every_sid.update(s["Sid"] for s in deploy + boundary)
        actions: set[str] = set()
        for statement in deploy:
            if statement["Effect"] != "Allow":
                continue
            for action in as_list(statement["Action"]):
                if action in EXPAND:
                    actions.update(a for a in table if a.startswith(action[:-1]))
                elif "*" in action:
                    failures.append(f"{statement['Sid']}: {action} is a wildcard the check cannot expand")
                else:
                    actions.add(action)
        for action in sorted(actions):
            if action in HARMLESS:
                continue
            if action not in table and action.split(":")[1] not in ("UpdatePublicKey", "DeletePublicKey", "UpdateKeyGroup", "DeleteKeyGroup"):
                failures.append(f"{action} is allowed but has no other app's resource to try it on: list it in kinds()")
                continue
            for kind in [table.get(action, "unscoped"), *ALSO.get(action, [])]:
                for label, resource, context in foreign(kind):
                    want = known_gap(phase, label, action)
                    # Adding our tag through /tags is no API call of its own; the path is tried with every verb.
                    expect(want, deploy, f"{phase}, {label}", action, resource, context)

        # Changing or deleting a public key or a key group of another app must not be possible at all.
        for action in ("cloudfront:UpdatePublicKey", "cloudfront:DeletePublicKey", "cloudfront:UpdateKeyGroup", "cloudfront:DeleteKeyGroup"):
            expect(False, deploy, phase, action, "*", {})
        # Every other app's listed resource is denied for reads too.
        for action, resource in (
            ("cloudfront:GetOriginAccessControl", cf("origin-access-control", "ELISTEDOAC001")),
            ("cloudfront:GetResponseHeadersPolicy", cf("response-headers-policy", "22222222-2222-2222-2222-222222222222")),
        ):
            expect(False, deploy, f"{phase}, listed", action, resource, {})
        # Their tagged or other-named API stays closed even if a later change widened the allows.
        wide = [{"Sid": "Wide", "Effect": "Allow", "Action": "*", "Resource": "*"}]
        denies = wide + [s for s in deploy if s["Effect"] == "Deny"]
        expect(False, denies, f"{phase}, denies alone", "apigateway:DELETE", apigw("/apis/newapi0001"), THEIR_TAG)
        expect(False, denies, f"{phase}, denies alone", "apigateway:DELETE", apigw("/apis/newapi0001"), {"apigateway:Resource/ApiName": "otherapp-api"})
        expect(False, denies, f"{phase}, denies alone", "cloudfront:DeleteDistribution", cf("distribution", "ENEWDIST00001"), {})
        expect(False, denies, f"{phase}, denies alone", "cognito-idp:UpdateUserPool", pool("NEWER0001"), {})
        # Tagging during CreateUserPool is allowed on the literal userpool/* only, never on a pool that exists.
        allows = [s for s in deploy if s["Effect"] == "Allow"]
        expect(False, allows, f"{phase}, allows alone", "cognito-idp:TagResource", pool("NEWER0001"), TAG_IT)

        for when, action, resource, context in DEPLOY:
            if phase in when:
                expect(True, deploy, f"{phase}, deploy", action, resource, context)
        for action, resource, context in NEVER:
            expect(False, deploy, f"{phase}, never", action, resource, context)
        for action, resource, context in FUNCTION_FOREIGN:
            expect(False, boundary, f"{phase}, function role", action, resource, context)
        for action, resource, context in FUNCTION_OWN:
            expect(True, boundary, f"{phase}, function role", action, resource, context)

    for sid in sorted(every_sid - used - {"Wide"}):
        failures.append(f"no case is decided by the statement {sid}")

    for failure in failures[:40]:
        print(f"FAIL: {failure}")
    if failures:
        print(f"{len(failures)} failures in {tried} cases")
        return 1
    print(f"iam: {tried} cases, {len(every_sid)} statements, all as expected")
    return 0


if __name__ == "__main__":
    sys.exit(main())
