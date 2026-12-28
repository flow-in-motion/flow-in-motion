terraform {
  required_version = ">= 1.12, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  backend "s3" {
    bucket       = "flow-in-motion-staging-opentofu-state-${var.staging_aws_account_id}"
    key          = "flow-in-motion/staging/opentofu.tfstate"
    region       = var.aws_region
    encrypt      = true
    use_lockfile = true

    allowed_account_ids = local.staging_aws_account_allowlist
  }
}

locals {
  production_aws_account_ids = [var.production_aws_account_id, "333596350711"]

  # Reject both known production accounts even before provider validation.
  staging_aws_account_allowlist = [contains(local.production_aws_account_ids, var.staging_aws_account_id) ? "INVALID" : var.staging_aws_account_id]
}

provider "aws" {
  region              = var.aws_region
  allowed_account_ids = local.staging_aws_account_allowlist

  default_tags {
    tags = {
      Application = "flow-in-motion"
      Environment = "staging"
      ManagedBy   = "opentofu"
    }
  }
}
