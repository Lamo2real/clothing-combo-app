output "queue_urls" { value = { for k, q in aws_sqs_queue.this : k => q.url } }
output "queue_arns" { value = { for k, q in aws_sqs_queue.this : k => q.arn } }
output "queue_names" { value = { for k, q in aws_sqs_queue.this : k => q.name } }
output "dlq_names" { value = { for k, q in aws_sqs_queue.dlq : k => q.name } }
# The queue-to-function mappings are made by modules/triggers.
output "triggers" {
  value = {
    for k, v in local.queues : k => {
      queue_arn    = aws_sqs_queue.this[k].arn
      function_arn = k == "cut" ? module.cut.arn : module.tag.arn
      concurrency  = v.concurrency
    }
  }
}
output "function_names" { value = { cut = module.cut.name, tag = module.tag.name } }
output "cut_policy" { value = module.cut.policy }
output "tag_policy" { value = module.tag.policy }
output "ecr_repository_url" { value = aws_ecr_repository.cut.repository_url }
