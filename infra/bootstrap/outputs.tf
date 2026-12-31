# Each goes into the repository setting of the same name in capitals, as the kind marked (docs/DEPLOYMENT.md section 2).
# The ARNs hold the account id: secrets, which GitHub masks in the public logs.
output "aws_deploy_role_arn" { value = aws_iam_role.deploy.arn }   # secret
output "role_boundary_arn" { value = aws_iam_policy.boundary.arn } # secret
output "tf_state_bucket" { value = aws_s3_bucket.state.bucket }    # variable
