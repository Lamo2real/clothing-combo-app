output "arn" { value = aws_lambda_function.this.arn }
output "name" { value = aws_lambda_function.this.function_name }
output "invoke_arn" { value = aws_lambda_function.this.invoke_arn }
output "policy" { value = aws_iam_role_policy.this.policy }
output "boundary_arn" { value = aws_iam_role.this.permissions_boundary }
output "memory" { value = aws_lambda_function.this.memory_size }
output "timeout" { value = aws_lambda_function.this.timeout }
output "handler" { value = aws_lambda_function.this.handler }
