variable "aws_region" {
  description = "AWS region for staging infrastructure and its state bucket."
  type        = string
  default     = "ap-southeast-2"
  nullable    = false
}

variable "production_aws_account_id" {
  description = "AWS account ID of production, used to reject production as a staging target."
  type        = string
  nullable    = false

  validation {
    condition     = can(regex("^[0-9]{12}$", var.production_aws_account_id))
    error_message = "Provide the 12-digit production AWS account ID."
  }
}

variable "staging_aws_account_id" {
  description = "AWS account ID dedicated to staging."
  type        = string
  nullable    = false

  validation {
    condition     = can(regex("^[0-9]{12}$", var.staging_aws_account_id)) && !contains(local.production_aws_account_ids, var.staging_aws_account_id)
    error_message = "Provide a 12-digit staging AWS account ID distinct from production."
  }
}

variable "production_supabase_project_ref" {
  description = "Supabase project reference of production, used to reject production as a staging target."
  type        = string
  nullable    = false

  validation {
    condition     = can(regex("^[a-z0-9]{20}$", var.production_supabase_project_ref))
    error_message = "Provide the 20-character production Supabase project reference."
  }
}

variable "staging_supabase_project_ref" {
  description = "Supabase project reference dedicated to staging."
  type        = string
  nullable    = false

  validation {
    condition = (
      can(regex("^[a-z0-9]{20}$", var.staging_supabase_project_ref)) &&
      !contains([var.production_supabase_project_ref, "xetrfbjblunoygvenubw"], var.staging_supabase_project_ref)
    )
    error_message = "Provide a 20-character staging Supabase project reference distinct from production."
  }
}

variable "frontend_origin" {
  description = "Exact HTTPS origin of the separately hosted staging frontend."
  type        = string
  nullable    = false

  validation {
    condition = (
      can(regex("^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]([a-z0-9-]*[a-z0-9])?$", var.frontend_origin)) &&
      !can(regex("^https://([^/]+\\.)?flowinmotion\\.org$", var.frontend_origin))
    )
    error_message = "Use a dedicated HTTPS staging frontend hostname outside flowinmotion.org, with no path, query, or port."
  }
}

variable "lambda_package_path" {
  description = "Absolute path to the Lambda ZIP produced by the application build."
  type        = string
  nullable    = false
}

variable "lambda_reserved_concurrency" {
  description = "Optional staging Lambda concurrency cap. Default -1 uses the shared staging account pool."
  type        = number
  default     = -1
  nullable    = false

  validation {
    condition = (
      var.lambda_reserved_concurrency == -1 ||
      (floor(var.lambda_reserved_concurrency) == var.lambda_reserved_concurrency && var.lambda_reserved_concurrency >= 1 && var.lambda_reserved_concurrency <= 5)
    )
    error_message = "Use -1 for unreserved concurrency or an integer between one and five."
  }
}
