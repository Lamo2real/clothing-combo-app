# The tls provider is real: it makes a throwaway key in memory and needs no network.
mock_provider "aws" {
  override_during = plan

  mock_data "aws_ssm_parameter" {
    defaults = { value = "-----BEGIN PUBLIC KEY-----\nTEST\n-----END PUBLIC KEY-----\n" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = { domain_name = "test.cloudfront.net", arn = "arn:aws:cloudfront::123456789012:distribution/TEST" }
  }
  mock_resource "aws_cloudfront_origin_access_control" {
    defaults = { id = "OAC" }
  }
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/wardrobe-test-spa-rewrite" }
  }
  mock_resource "aws_cloudfront_public_key" {
    defaults = { id = "KTEST" }
  }
  mock_resource "aws_cloudfront_key_group" {
    defaults = { id = "GROUP" }
  }
}

variables {
  name              = "wardrobe-test"
  region            = "eu-north-1"
  web_domain_name   = "web.s3.eu-north-1.amazonaws.com"
  media_domain_name = "media.s3.eu-north-1.amazonaws.com"
  media_bucket      = "wardrobe-test-media"
  api_endpoint      = "https://test.execute-api.eu-north-1.amazonaws.com"
}

run "three_behaviours" {
  command = plan

  assert {
    condition     = aws_cloudfront_distribution.this.http_version == "http2and3" && aws_cloudfront_distribution.this.default_cache_behavior[0].compress
    error_message = "HTTP/3 and compression."
  }

  assert {
    condition = anytrue([
      for b in aws_cloudfront_distribution.this.ordered_cache_behavior :
      b.path_pattern == "/img/*" && b.trusted_key_groups == tolist(["GROUP"]) && b.target_origin_id == "media"
    ])
    error_message = "Images need signed cookies."
  }

  assert {
    condition = anytrue([
      for b in aws_cloudfront_distribution.this.ordered_cache_behavior :
      b.path_pattern == "/v1/*" && b.target_origin_id == "api" && b.cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" && length(b.function_association) == 0
    ])
    error_message = "The API is never cached and never rewritten to index.html."
  }

  assert {
    condition     = alltrue([for o in aws_cloudfront_distribution.this.origin : o.domain_name != "" && (o.origin_id == "api" || o.origin_access_control_id != null)])
    error_message = "Both buckets are read through origin access control."
  }

  assert {
    condition = anytrue([
      for i in aws_cloudfront_response_headers_policy.this["images"].custom_headers_config[0].items :
      i.header == "Cache-Control" && strcontains(i.value, "immutable")
    ])
    error_message = "Images are cached as immutable."
  }
}

run "security_headers" {
  command = plan

  assert {
    condition = anytrue([
      for i in aws_cloudfront_response_headers_policy.this["app"].custom_headers_config[0].items :
      i.header == "Permissions-Policy" && strcontains(i.value, "camera=(self)") && strcontains(i.value, "geolocation=(self)")
    ])
    error_message = "Camera and location are allowed for the app itself."
  }

  assert {
    condition = alltrue([
      for part in [
        "default-src 'self';", "script-src 'self' 'wasm-unsafe-eval';", "worker-src 'self' blob:;", "object-src 'none';",
        "frame-ancestors 'none';", "https://wardrobe-test-media.s3.eu-north-1.amazonaws.com",
      ] : strcontains(aws_cloudfront_response_headers_policy.this["app"].security_headers_config[0].content_security_policy[0].content_security_policy, part)
    ])
    error_message = "The content security policy is strict and allows WebAssembly, workers and uploads."
  }

  assert {
    condition     = !strcontains(aws_cloudfront_response_headers_policy.this["app"].security_headers_config[0].content_security_policy[0].content_security_policy, "'unsafe-eval'")
    error_message = "No eval."
  }
}

run "signing_key_stays_out_of_state" {
  command = plan

  assert {
    condition     = aws_ssm_parameter.signing_private.type == "SecureString" && aws_ssm_parameter.signing_private.value_wo_version == 1
    error_message = "The private key is a SecureString written once."
  }

  assert {
    condition     = aws_ssm_parameter.signing_private.name != "" && length(regexall("ephemeral \"tls_private_key\" \"signing\"", file("main.tf"))) == 1 && length(regexall("resource \"tls_private_key\"", file("main.tf"))) == 0 && length(regexall("(?m)^\\s+value\\s+= ephemeral", file("main.tf"))) == 0
    error_message = "The key is ephemeral and only written through value_wo."
  }

  assert {
    condition     = aws_ssm_parameter.signing_private.name != "" && length(regexall("(?s)resource \"aws_ssm_parameter\" \"signing_private\".*?prevent_destroy = true", file("main.tf"))) == 1
    error_message = "The key is never destroyed by a deploy."
  }
}

run "downloads" {
  command = plan

  assert {
    condition = alltrue([
      for path in ["/downloads/manifest.json", "/downloads/latest.json"] : anytrue([
        for b in aws_cloudfront_distribution.this.ordered_cache_behavior :
        b.path_pattern == path && b.cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" && length(b.function_association) == 0
      ])
    ])
    error_message = "The list of downloads is never cached."
  }

  assert {
    condition = anytrue([
      for b in aws_cloudfront_distribution.this.ordered_cache_behavior :
      b.path_pattern == "/downloads/*" && b.target_origin_id == "web" && length(b.function_association) == 0
    ])
    error_message = "Installers are served as they are: a missing one is never index.html."
  }

  assert {
    condition = (
      index([for b in aws_cloudfront_distribution.this.ordered_cache_behavior : b.path_pattern], "/downloads/manifest.json") <
      index([for b in aws_cloudfront_distribution.this.ordered_cache_behavior : b.path_pattern], "/downloads/*")
    )
    error_message = "The first match wins: manifest.json comes before the other downloads."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.this.custom_error_response) == 0
    error_message = "No error page is put in place of a missing file."
  }
}
