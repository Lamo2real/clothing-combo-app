output "app_origin" { value = aws_ssm_parameter.app_origin.insecure_value }
output "distribution_id" { value = aws_cloudfront_distribution.this.id }
output "distribution_arn" { value = aws_cloudfront_distribution.this.arn }
output "key_pair_id" { value = aws_cloudfront_public_key.signing.id }
output "private_key_param" { value = aws_ssm_parameter.signing_private.name }
output "private_key_param_arn" { value = aws_ssm_parameter.signing_private.arn }
