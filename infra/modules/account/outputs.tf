output "function_name" { value = module.fn.name }
output "function_arn" { value = module.fn.arn }
output "dlq_name" { value = aws_sqs_queue.dlq.name }
output "policy" { value = module.fn.policy }
