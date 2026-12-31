# deploy.yml reads these for the web upload, config.json and the smoke test. None of them is secret.
output "app_url" { value = module.frontend.app_origin }
output "distribution_id" { value = module.frontend.distribution_id }
output "web_bucket" { value = module.storage.web_bucket }
output "region" { value = var.region }
output "user_pool_id" { value = module.auth.user_pool_id }
output "user_pool_client_id" { value = module.auth.user_pool_client_id }
output "private_key_param" { value = module.frontend.private_key_param }
output "key_pair_id" { value = module.frontend.key_pair_id }
