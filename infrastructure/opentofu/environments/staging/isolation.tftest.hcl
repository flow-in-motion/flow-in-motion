mock_provider "aws" {
  mock_data "aws_secretsmanager_secret" {
    defaults = {
      arn = "arn:aws:secretsmanager:ap-southeast-2:111111111111:secret:flow-in-motion/staging/api-database-mocked"
    }
  }

  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::111111111111:role/flow-in-motion-staging-api-role"
    }
  }

  mock_resource "aws_cloudwatch_log_group" {
    defaults = {
      arn = "arn:aws:logs:ap-southeast-2:111111111111:log-group:/aws/apigateway/staging-mocked"
    }
  }

  mock_resource "aws_apigatewayv2_api" {
    defaults = {
      execution_arn = "arn:aws:execute-api:ap-southeast-2:111111111111:mockedapi"
    }
  }
}

variables {
  staging_aws_account_id          = "111111111111"
  production_aws_account_id       = "222222222222"
  staging_supabase_project_ref    = "abcdefghijklmnopqrst"
  production_supabase_project_ref = "zyxwvutsrqponmlkjihg"
  frontend_origin                 = "https://flow-in-motion-staging.example.com"

  # The mock provider needs a readable file for the artifact hash.
  lambda_package_path = "api.tf"
}

run "staging_api_targets_staging_supabase_and_frontend" {
  command = plan

  assert {
    condition     = one(aws_lambda_function.api.environment).variables.SUPABASE_URL == "https://abcdefghijklmnopqrst.supabase.co"
    error_message = "Staging must authenticate against its dedicated Supabase project's issuer."
  }

  assert {
    condition     = one(aws_lambda_function.api.environment).variables.POSTGRES_VERIFY_SUPABASE_PROJECT == "true"
    error_message = "The staging API must verify that database credentials match the staging Supabase project."
  }

  assert {
    condition     = one(one(aws_apigatewayv2_api.api.cors_configuration).allow_origins) == var.frontend_origin
    error_message = "The staging API must allow only the configured staging origin."
  }

  assert {
    condition     = one(aws_apigatewayv2_stage.default.default_route_settings).throttling_rate_limit == 5
    error_message = "The public staging HTTP API must be rate limited."
  }
}

run "reject_same_aws_account" {
  command = plan

  variables {
    staging_aws_account_id = "222222222222"
  }

  expect_failures = [var.staging_aws_account_id]
}

run "reject_known_production_aws_account" {
  command = plan

  variables {
    staging_aws_account_id = "333596350711"
  }

  expect_failures = [var.staging_aws_account_id]
}

run "reject_same_supabase_project" {
  command = plan

  variables {
    staging_supabase_project_ref = "zyxwvutsrqponmlkjihg"
  }

  expect_failures = [var.staging_supabase_project_ref]
}

run "reject_known_production_supabase_project" {
  command = plan

  variables {
    staging_supabase_project_ref = "xetrfbjblunoygvenubw"
  }

  expect_failures = [var.staging_supabase_project_ref]
}

run "reject_production_frontend" {
  command = plan

  variables {
    frontend_origin = "https://app.flowinmotion.org"
  }

  expect_failures = [var.frontend_origin]
}
