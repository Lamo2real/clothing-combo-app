# Deployment

Everything is in Terraform and runs in `eu-north-1`. GitHub Actions deploys `main` through OIDC; nothing is deployed
from a laptop except the one-time bootstrap below. The account is shared with other apps.

## 1. One-time bootstrap

Run by the owner, with their own admin credentials.

Before you start:

- Terraform 1.11 or newer.
- The account already has the OIDC provider `token.actions.githubusercontent.com` with audience `sts.amazonaws.com`.
  The bootstrap looks it up. It never creates or changes it.
- The repository's immutable subject prefix:

  ```bash
  gh api repos/OWNER/NAME/actions/oidc/customization/sub --jq .sub_claim_prefix
  ```

  It looks like `repo:OWNER@123/NAME@456`.

- The AWS CLI (v2) and `jq`, signed in with the same admin credentials.

Then, from the repository root:

```bash
bash scripts/bootstrap-inventory.sh > infra/bootstrap/inventory.auto.tfvars.json
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap apply \
  -var github_repository=OWNER/NAME \
  -var github_immutable_subject_prefix='repo:OWNER@123/NAME@456'
```

### The inventory

`scripts/bootstrap-inventory.sh` only reads. It writes the two variables the bootstrap requires:

| Variable | What the script puts in it |
|---|---|
| `protected_resource_arns` | Every CloudFront distribution, origin access control and custom response headers policy, HTTP API and user pool that is **not** this stack's. The deploy role is denied everything on them |
| `own_resources` | The ids of this stack's distribution, HTTP API, origin access control and response headers policies. All empty before the first deploy |

The file holds the account id and other apps' ids. Git ignores it (`*.tfvars.json`); keep it that way. At most 100
other resources fit; Terraform refuses more.

### Run it again

Run the same commands (script, then apply):

1. **Right after the first successful deploy. Do not skip this.** Until then the role may still tag a distribution that
   has no tag, and reach the routes and stages of any HTTP API not in the inventory, because this stack's own ids do
   not exist yet. Afterwards it may only touch its own.
2. Whenever another app in the account adds a distribution, HTTP API, user pool, origin access control or header
   policy, so that it is denied by name too.
3. When a deploy stops with `AccessDenied` on a header policy, origin access control or API that this stack has just
   added: its id is not known yet.

### Make someone an admin

Admins see who uses the app and can add, pause and delete people. Only the owner's AWS credentials can make one, after
the person has an account:

```bash
pool="$(aws cognito-idp list-user-pools --max-results 60 --region eu-north-1 --query "UserPools[?Name=='wardrobe-prod-users'].Id" --output text)"
aws cognito-idp admin-add-user-to-group --region eu-north-1 --user-pool-id "$pool" --group-name admin --username EMAIL
```

They log out and in again. `admin-remove-user-from-group` takes it back, at once. The admin function needs the boundary
of this version: run the bootstrap again after the change that added it.

### What it creates

| Resource | What it is |
|---|---|
| S3 bucket `wardrobe-prod-tfstate-<random>` | Terraform state for prod. Private, public access blocked, encrypted, versioned (old versions kept 90 days), TLS only, `prevent_destroy` |
| IAM policy `wardrobe-prod-role-boundary` | The most any `wardrobe-prod-*` role can ever do (below) |
| IAM role `wardrobe-github-deploy` | What GitHub Actions assumes, for at most 2 hours |
| IAM policies `wardrobe-prod-deploy-data`, `-compute`, `-iam`, `-edge`, `-services` | The role's permissions, attached to it |
| IAM policies `wardrobe-prod-deploy-protected-<n>` | The denies for other apps' resources, 60 ARNs each. None if the list is empty |

It reads the OIDC provider and the account id. It changes no account setting and touches nothing that exists.

State for the bootstrap stays in `infra/bootstrap/terraform.tfstate` on your machine (git ignores it). Keep it. If it
is lost, import the resources again with `terraform import`.

### Who can assume the role

Only the `main` branch of this repository. The token's audience must be `sts.amazonaws.com` and its subject must be
exactly one of:

- `repo:OWNER/NAME:ref:refs/heads/main`
- `repo:OWNER@123/NAME@456:ref:refs/heads/main`

Pull requests, other branches and forks cannot. Whoever can push to `main` can deploy, so protect that branch.

### What the role may do

- **By name** (`wardrobe-prod-*`): S3 buckets, the DynamoDB table, SQS queues, ECR repositories, Lambda functions, log
  groups, SSM parameters under `/wardrobe-prod/`, the SNS topic and its subscriptions, CloudWatch alarms, the budget,
  the CloudFront viewer function and IAM roles. A queue trigger is told apart by the function it feeds.
- **By the tag `Project=wardrobe`**: the CloudFront distribution and the Cognito user pool, whose ids are random. A new
  pool is tagged while it is created; IAM checks that on `userpool/*`, and the role is allowed it only on that literal
  name, which no existing pool has.
- **By its own ids** (from the inventory): the HTTP API, and changes to the origin access control and response headers
  policies.
- **IAM**: create `wardrobe-prod-*` roles and write their policies only when the role carries the boundary; pass them
  only to Lambda. It cannot attach managed policies, remove the boundary or change it, and cannot change itself.
- **Denied**: reading, writing or deleting photos; invoking the functions; deleting a bucket; changing the state
  bucket's settings; anything on a resource in `protected_resource_arns`. It has no permission to read table items,
  queue messages or the user list, or to delete the table or the user pool.

It does deploy the code and write the function roles, so a bad commit on `main` could still reach user data through them.

`scripts/check-iam-policies.sh` evaluates these statements against made-up resources of another app, before and after
the first deploy. It is not AWS: the policies have never been evaluated by IAM.

### Where IAM falls short

| What | Effect |
|---|---|
| CloudFront public keys and key groups | IAM has no resource scope and no tags for them, so a deny by ARN would do nothing. The role can create them and read any of them, and can **never** change or delete one |
| CloudFront origin access controls and response headers policies | No tags. Changed and deleted only by this stack's own ids. Any can be read, except those in the inventory |
| Before the second bootstrap run | A tag condition cannot tell a new resource from an old one without tags. An untagged distribution, or the routes and stages of an HTTP API, **created after the inventory** could be tagged or changed until you run it again |
| `lambda:GetEventSourceMapping`, `ListEventSourceMappings`, `ListTags`; `ssm:DescribeParameters`; `logs:DescribeLogGroups`; `cloudwatch:DescribeAlarms` | Read-only lists that show other apps' names and settings, never secret values |

The HTTP API and the queue triggers carry no tags on purpose: tagging them would need a permission that IAM cannot keep
off another app's API or trigger. The API's stage is tagged, so the budget still counts it.

### The boundary

A function role can at most: write `wardrobe-prod-*` logs; use items of `wardrobe-prod-*` tables; read, write, list and
delete in `wardrobe-prod-*` buckets (never the state bucket); use `wardrobe-prod-*` queues; invoke `wardrobe-prod-*`
functions; read `/wardrobe-prod/*` parameters; list, invite, pause, sign out and delete users of a pool tagged `Project=wardrobe` (never make an admin or set a password); and call
Claude models in EU regions through this account's default Bedrock project.

## 2. Repository settings

Settings, then Secrets and variables, then Actions.

| Kind | Name | Value |
|---|---|---|
| Secret | `AWS_DEPLOY_ROLE_ARN` | bootstrap output `aws_deploy_role_arn` |
| Variable | `TF_STATE_BUCKET` | bootstrap output `tf_state_bucket` |
| Secret | `ROLE_BOUNDARY_ARN` | bootstrap output `role_boundary_arn` |
| Secret (optional) | `ALARM_EMAIL` | where alarm and budget emails go |

The workflow logs are public. The two ARNs hold the account id, so they are secrets, which GitHub masks.

## 3. Once in the AWS console

These are account settings, so Terraform leaves them alone.

1. **Model access.** In Amazon Bedrock (`eu-north-1`), make sure Claude Haiku 5.5 can be used. An Anthropic model may
   need a one-time form and a first use by an admin.
2. **Cost allocation tag.** After the first deploy, activate the tag `Project` under Billing, Cost allocation tags. It
   can take a day to appear. Until then the 30 USD budget counts nothing.
   The photo tagger's Bedrock calls carry no `Project` tag, so do not expect this budget to count them. Check Bedrock
   spend in Cost Explorer (it includes other apps' use). The daily photo limits bound it.
3. **Quotas.** Check that Lambda allows 6144 MB of memory and has spare concurrency (up to 15 for the queues, more for
   the API), and that the Bedrock quota for Haiku is enough.
4. **Email.** Cognito's built-in sender allows about 50 emails a day for the whole account, shared with other apps.
   The app allows 30 unconfirmed sign-up attempts a day (`signupAttemptsPerDay`), but that cap does not cover
   password-reset or resend-code emails. A public launch needs its own email sender: Amazon SES with production access
   and a domain, which is not set up.

## 4. Deploying

Push to `main`, or run the `deploy` workflow by hand. Changes to only `docs/**`, top-level `*.md` or `LICENSE` do not
deploy.

1. **preflight**: without the two secrets and the variable the run ends green with a notice.
2. **build**: the Lambda zip and the web app, with no AWS credentials.
3. **deploy**: build the cut-out image (and push it, once the repository exists), `terraform plan`, the delete gate,
   apply the saved plan, check the signing key, upload the web app, smoke test.

The first deploy creates everything and takes longest. Then confirm the email AWS sends for the alarm subscription, and
**run the inventory and the bootstrap again** (section 1).

The cut-out image is tagged from `api/cut/**`, `api/src/**` and `config/models.json`. `scripts/push-image.sh` passes
`cutModel.sha256` from that file to the build, which refuses a model file that does not match it.

**The delete gate** (`scripts/check-plan-deletes.sh`) stops the run before apply if the plan would delete or replace the
table, the user pool or its client, a bucket, the distribution (the app's address), the HTTP API (the deploy role knows
it by its id), the bucket name suffix or a signing key parameter. The table, pool and buckets also have `prevent_destroy`.

**Rolling back**: revert the commit and push. The web bucket is versioned for 30 days.

### Cache headers

| File | `Cache-Control` |
|---|---|
| `assets/**` | one year, immutable |
| `index.html`, `sw.js`, `manifest.webmanifest` | `no-cache` |
| `config.json` | `no-store` |
| other files | one hour |
| `downloads/*.dmg`, `*.exe` | five minutes (section 9) |
| `downloads/manifest.json`, `latest.json` | `no-store` |
| `/img/*` | `private`, one year, immutable (set by CloudFront) |

## 5. The image signing key

CloudFront signs nothing itself: the API signs cookies with a private key, and CloudFront checks them with the public
half. Terraform makes the pair in memory and writes it to `/wardrobe-prod/cdn/private-key` and `public-key` with
write-only arguments, once. The private key is never in a plan or in state, and later deploys leave it as it is.

There is no scheduled rotation.

### If the signing key halves differ, or to replace a leaked key

The deploy role cannot change a key group or delete a public key (section 1), so the middle step is yours. Images may
not load between steps 2 and 4.

1. Delete **both** parameters (`/wardrobe-prod/cdn/private-key` and `public-key`) in the SSM console.
2. Run the deploy. It writes a new pair and creates the new CloudFront public key, then stops with `AccessDenied` on the
   key group.
3. In the CloudFront console, edit the key group `wardrobe-prod-media`: put the new `wardrobe-prod-media-...` key in,
   take the old one out, and delete the old public key.
4. Run the deploy again. Signed-in users get new cookies from the app.

## 6. Switches and limits

The item `pk = SYSTEM`, `sk = CONFIG` in the table changes limits and turns sign-up, cutting or tagging off without a
deploy (`api/src/wardrobe_api/config.py` lists the attribute names).

## 7. Alarms

Email goes to `ALARM_EMAIL` for: any error of a function, anything in a dead-letter queue, a queue message older than 30
minutes, any 5xx from the API, and the budget at 50, 80 and 100% spent or forecast over 100%.

A refused sign-up (switched off, today's places taken, no consent) does not alarm. Cognito can only be refused with an
error, so Lambda counts it; the sign-up alarm subtracts the `signup.refused` lines of the function's log from its
errors. Crashes and timeouts still alarm.

## 8. Checking the infrastructure locally

No credentials and no AWS calls.

```bash
terraform -chdir=infra fmt -check -recursive
for d in infra/bootstrap infra/envs/prod infra/modules/*; do
  terraform -chdir="$d" init -backend=false && terraform -chdir="$d" validate && terraform -chdir="$d" test
done
(cd infra && tflint --recursive --config "$PWD/.tflint.hcl")
bash scripts/check-iam-policies.sh
shellcheck scripts/*.sh && for t in scripts/test-*.sh; do bash "$t"; done
actionlint
```

## 9. Desktop apps

The `desktop` workflow runs when `desktop/` changes on `main`, or by hand from `main`. It needs the settings of
section 2 and a finished first deploy; without them it ends green with a notice. **After the first deploy, run it once
by hand.**

1. **plan**: reads `app_url`, `web_bucket` and `distribution_id` from the Terraform state. Changes nothing.
2. **build** (macOS and Windows runners, no AWS credentials): resolves crates from the committed `Cargo.lock` (nothing
   new allowed), runs the tests (on the Mac), builds `Wardrobe.dmg` (universal) and `Wardrobe-Setup.exe`.
3. **publish** (only when both built): `scripts/publish-desktop.sh` uploads them under `downloads/`, writes
   `downloads/manifest.json` from what is in the bucket and refreshes `/downloads/*`. It uses the deploy role as it is.

The version is `1.<run number of this workflow>.0`. Do not rename the workflow file: the number would start again.

The installers carry no Apple or Microsoft certificate. On a Mac: System Settings, Privacy & Security, Open Anyway.
On Windows: More info, Run anyway.

### Self-update (optional, off until you set it up)

Make a key pair once, on your own machine, in `desktop/` (`npm ci`, then `npx tauri signer generate -w
~/.wardrobe-update.key`). Keep the private key and its password somewhere safe: without them installed apps can never be
updated again.

| Kind | Name | Value |
|---|---|---|
| Secret | `TAURI_SIGNING_PRIVATE_KEY` | the private key file's contents |
| Secret (if the key has one) | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | its password |
| Variable | `TAURI_UPDATER_PUBKEY` | the public key file's contents |

With both the secret and the variable set, the next run builds apps that update themselves. Apps installed before that
do not: install them again once. With either one missing, installers are built without self-update.
