variable "triggers" {
  type = map(object({
    queue_arn    = string
    function_arn = string
    concurrency  = number
  }))
}
