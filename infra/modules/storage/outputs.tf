output "media_bucket" { value = aws_s3_bucket.this["media"].bucket }
output "media_bucket_arn" { value = aws_s3_bucket.this["media"].arn }
output "media_domain_name" { value = aws_s3_bucket.this["media"].bucket_regional_domain_name }
output "web_bucket" { value = aws_s3_bucket.this["web"].bucket }
output "web_domain_name" { value = aws_s3_bucket.this["web"].bucket_regional_domain_name }
