locals {
  api_function_name = "flow-in-motion-staging-api"
}

data "aws_secretsmanager_secret" "database" {
  name = "flow-in-motion/staging/api-database"
}

resource "aws_iam_role" "api" {
  name = "${local.api_function_name}-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "api" {
  name = "${local.api_function_name}-runtime"
  role = aws_iam_role.api.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Effect   = "Allow"
        Resource = "${aws_cloudwatch_log_group.lambda.arn}:*"
      },
      {
        Action   = "secretsmanager:GetSecretValue"
        Effect   = "Allow"
        Resource = data.aws_secretsmanager_secret.database.arn
      },
    ]
  })
}

resource "aws_lambda_function" "api" {
  function_name = local.api_function_name
  description   = "Flow in Motion staging NestJS API"
  role          = aws_iam_role.api.arn

  filename         = var.lambda_package_path
  source_code_hash = filebase64sha256(var.lambda_package_path)

  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "dist/lambda.handler"
  memory_size                    = 1024
  timeout                        = 25
  reserved_concurrent_executions = var.lambda_reserved_concurrency

  environment {
    variables = {
      APP_URL                          = var.frontend_origin
      DATABASE_SECRET_ARN              = data.aws_secretsmanager_secret.database.arn
      LOG_LEVEL                        = "info"
      NODE_ENV                         = "production"
      POSTGRES_VERIFY_SUPABASE_PROJECT = "true"
      SUPABASE_JWT_AUDIENCE            = "authenticated"
      SUPABASE_URL                     = "https://${var.staging_supabase_project_ref}.supabase.co"
    }
  }

  depends_on = [aws_iam_role_policy.api]
}

resource "aws_apigatewayv2_api" "api" {
  name          = "${local.api_function_name}-http-api"
  protocol_type = "HTTP"

  cors_configuration {
    allow_origins = [var.frontend_origin]
    allow_headers = ["Authorization", "Content-Type"]
    allow_methods = ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]
    max_age       = 3600
  }
}

resource "aws_apigatewayv2_integration" "lambda" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_method     = "POST"
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 30000
}

resource "aws_apigatewayv2_route" "default" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.lambda.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_burst_limit = 10
    throttling_rate_limit  = 5
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api_gateway.arn
    format = jsonencode({
      requestId            = "$context.requestId"
      httpMethod           = "$context.httpMethod"
      routeKey             = "$context.routeKey"
      status               = "$context.status"
      responseLatency      = "$context.responseLatency"
      integrationRequestId = "$context.integration.requestId"
      integrationStatus    = "$context.integration.integrationStatus"
    })
  }

  depends_on = [aws_apigatewayv2_route.default]
}

resource "aws_lambda_permission" "api_gateway" {
  statement_id  = "AllowStagingApiGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/${aws_apigatewayv2_stage.default.name}/${aws_apigatewayv2_route.default.route_key}"
}
