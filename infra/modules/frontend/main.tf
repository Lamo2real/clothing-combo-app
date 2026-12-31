# One CloudFront distribution: the app at /, private images at /img/* (signed cookies) and the API at /v1/*.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
    tls = { source = "hashicorp/tls", version = ">= 4.1.0, < 5.0.0" }
  }
}

locals {
  tags = { Component = "frontend" }

  # AWS managed policies.
  caching_optimized      = "658327ea-f89d-4fab-a63d-7e88639e58f6"
  caching_disabled       = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
  all_viewer_except_host = "b689b0a8-53d0-40ab-baf2-68738e2966ac"

  # Fetched fresh on every visit, so a release shows up at once.
  no_cache_paths = ["/index.html", "/config.json", "/sw.js", "/manifest.webmanifest", "/downloads/manifest.json", "/downloads/latest.json"]

  # Presigned uploads go straight to the media bucket; boto3 may write either host.
  upload_hosts = "https://${var.media_bucket}.s3.${var.region}.amazonaws.com https://${var.media_bucket}.s3.amazonaws.com"

  csp = join("; ", [
    "default-src 'self'",
    # The cut-out preview and image encoders run as WebAssembly, some of it in workers.
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    "connect-src 'self' blob: https://cognito-idp.${var.region}.amazonaws.com ${local.upload_hosts}",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ])

  header_policies = {
    app    = {}
    images = { "Cache-Control" = "private, max-age=31536000, immutable" }
  }
}

# ---------- Signed-cookie key ----------
# A new key pair is made in memory on every run, and written to SSM only the first time (value_wo_version never
# changes), with write-only arguments: the private key is never in a plan or the state, and it stays the same across
# deploys. The public half goes through SSM too, because an ephemeral value cannot feed CloudFront directly.
# scripts/check-cdn-key.sh confirms after each deploy that the two halves still match.
ephemeral "tls_private_key" "signing" {
  algorithm = "RSA"
  rsa_bits  = 2048
}

resource "aws_ssm_parameter" "signing_public" {
  name             = "/${var.name}/cdn/public-key"
  type             = "String"
  value_wo         = ephemeral.tls_private_key.signing.public_key_pem
  value_wo_version = 1
  tags             = local.tags

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_ssm_parameter" "signing_private" {
  name             = "/${var.name}/cdn/private-key"
  type             = "SecureString"
  value_wo         = ephemeral.tls_private_key.signing.private_key_pem
  value_wo_version = 1
  tags             = local.tags

  lifecycle {
    prevent_destroy = true
  }
}

# The name goes through a value holder because Terraform puts off a data source that refers to a resource with any
# planned change. The key would then be unknown and the CloudFront public key replaced, which the deploy role cannot
# finish (it can never change the key group). The holder only changes while the parameter is being created, so only
# then does the read wait.
resource "terraform_data" "signing_public_name" {
  input = aws_ssm_parameter.signing_public.id
}

data "aws_ssm_parameter" "signing_public" {
  name = terraform_data.signing_public_name.output
}

resource "aws_cloudfront_public_key" "signing" {
  name_prefix = "${var.name}-media-"
  encoded_key = data.aws_ssm_parameter.signing_public.value

  # Changes only if the stored key pair is made again (DEPLOYMENT.md).
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudfront_key_group" "signing" {
  name  = "${var.name}-media"
  items = [aws_cloudfront_public_key.signing.id]
}

# ---------- Distribution ----------
resource "aws_cloudfront_origin_access_control" "s3" {
  name                              = "${var.name}-s3"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_function" "spa" {
  name    = "${var.name}-spa-rewrite"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/spa-rewrite.js")
}

resource "aws_cloudfront_response_headers_policy" "this" {
  for_each = local.header_policies
  name     = "${var.name}-${each.key}-headers"

  security_headers_config {
    content_security_policy {
      content_security_policy = local.csp
      override                = true
    }
    strict_transport_security {
      access_control_max_age_sec = 63072000
      include_subdomains         = true
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
  }

  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(self), geolocation=(self), microphone=(), payment=()"
      override = true
    }
    dynamic "items" {
      for_each = each.value
      content {
        header   = items.key
        value    = items.value
        override = true
      }
    }
  }
}

resource "aws_cloudfront_distribution" "this" {
  enabled             = true
  comment             = var.name
  default_root_object = "index.html"
  price_class         = "PriceClass_100"
  http_version        = "http2and3"
  is_ipv6_enabled     = true
  tags                = local.tags

  origin {
    origin_id                = "web"
    domain_name              = var.web_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
  }

  origin {
    origin_id                = "media"
    domain_name              = var.media_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
  }

  origin {
    origin_id   = "api"
    domain_name = trimprefix(var.api_endpoint, "https://")
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  default_cache_behavior {
    target_origin_id           = "web"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.caching_optimized
    response_headers_policy_id = aws_cloudfront_response_headers_policy.this["app"].id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.spa.arn
    }
  }

  ordered_cache_behavior {
    path_pattern               = "/v1/*"
    target_origin_id           = "api"
    viewer_protocol_policy     = "https-only"
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.caching_disabled
    origin_request_policy_id   = local.all_viewer_except_host
    response_headers_policy_id = aws_cloudfront_response_headers_policy.this["app"].id
  }

  ordered_cache_behavior {
    path_pattern               = "/img/*"
    target_origin_id           = "media"
    viewer_protocol_policy     = "https-only"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.caching_optimized
    trusted_key_groups         = [aws_cloudfront_key_group.signing.id]
    response_headers_policy_id = aws_cloudfront_response_headers_policy.this["images"].id
  }

  dynamic "ordered_cache_behavior" {
    for_each = local.no_cache_paths
    content {
      path_pattern               = ordered_cache_behavior.value
      target_origin_id           = "web"
      viewer_protocol_policy     = "redirect-to-https"
      allowed_methods            = ["GET", "HEAD"]
      cached_methods             = ["GET", "HEAD"]
      compress                   = true
      cache_policy_id            = local.caching_disabled
      response_headers_policy_id = aws_cloudfront_response_headers_policy.this["app"].id
    }
  }

  # The desktop installers (desktop.yml). After the no-cache paths, so manifest.json keeps its own behaviour: the first
  # match wins. No SPA rewrite: a missing installer is a 404, never index.html saved as a program. The installers are
  # uploaded with "max-age=300", which this policy follows, so they are cached briefly.
  ordered_cache_behavior {
    path_pattern               = "/downloads/*"
    target_origin_id           = "web"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.caching_optimized
    response_headers_policy_id = aws_cloudfront_response_headers_policy.this["app"].id
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # The *.cloudfront.net certificate. A TLS floor above TLSv1 needs a custom domain.
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

# The API signs cookies for this address. It is kept in SSM (docs/CONTRACTS.md section 4.3).
resource "aws_ssm_parameter" "app_origin" {
  name           = "/${var.name}/app-origin"
  type           = "String"
  insecure_value = "https://${aws_cloudfront_distribution.this.domain_name}"
  tags           = local.tags
}
