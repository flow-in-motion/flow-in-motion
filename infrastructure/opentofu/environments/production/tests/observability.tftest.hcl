# No backend, AWS credentials or deployment artifact are needed.
mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/test" }
  }
  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:ap-southeast-2:123456789012:function:test" }
  }
  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:ap-southeast-2:123456789012:log-group:test" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:ap-southeast-2:123456789012:test" }
  }
}

override_resource {
  target = aws_sqs_queue.cleanup_failures
  values = { arn = "arn:aws:sqs:ap-southeast-2:123456789012:failures" }
}

override_resource {
  target = aws_sqs_queue.cleanup_dlq
  values = { arn = "arn:aws:sqs:ap-southeast-2:123456789012:dlq" }
}

variables {
  supabase_url              = "https://example.invalid"
  budget_notification_email = "alerts@example.invalid"
  feedback_email_to         = "feedback@example.invalid"
  lambda_package_path       = "lambda.tf"
}

run "production_alerts" {
  command = plan

  # Restrict the mocked plan to alerting and its dependencies. DNS and SES
  # need independent fixtures unrelated to these assertions.
  plan_options {
    target = [
      aws_cloudwatch_metric_alarm.api_gateway_5xx,
      aws_cloudwatch_metric_alarm.api_gateway_latency,
      aws_cloudwatch_metric_alarm.lambda_throttles,
      aws_cloudwatch_metric_alarm.api_errors,
      aws_cloudwatch_metric_alarm.cleanup_errors,
      aws_cloudwatch_metric_alarm.cleanup_dlq_messages,
      aws_cloudwatch_metric_alarm.cleanup_failure_messages,
      aws_cloudwatch_metric_alarm.cleanup_destination_delivery_failures,
      aws_apigatewayv2_stage.default,
      aws_lambda_function.api,
      aws_scheduler_schedule.cleanup,
    ]
  }

  assert {
    condition = alltrue([
      for alarm in [
        aws_cloudwatch_metric_alarm.api_gateway_5xx,
        aws_cloudwatch_metric_alarm.api_gateway_latency,
        aws_cloudwatch_metric_alarm.lambda_throttles["api"],
        aws_cloudwatch_metric_alarm.lambda_throttles["cleanup"],
        aws_cloudwatch_metric_alarm.api_errors,
        aws_cloudwatch_metric_alarm.cleanup_errors,
        aws_cloudwatch_metric_alarm.cleanup_dlq_messages,
        aws_cloudwatch_metric_alarm.cleanup_failure_messages,
        aws_cloudwatch_metric_alarm.cleanup_destination_delivery_failures
        ] : (
        alarm.alarm_actions == toset([aws_sns_topic.operations.arn]) &&
        alarm.ok_actions == toset([aws_sns_topic.operations.arn]) &&
        alarm.treat_missing_data == "notBreaching"
      )
    ])
    error_message = "Send incidents and recoveries to operations while allowing for idle periods."
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.api_gateway_5xx.metric_name == "5xx" &&
      aws_cloudwatch_metric_alarm.api_gateway_5xx.statistic == "Sum" &&
      aws_cloudwatch_metric_alarm.api_gateway_5xx.dimensions.ApiId == aws_apigatewayv2_api.api.id &&
      aws_cloudwatch_metric_alarm.api_gateway_latency.dimensions.ApiId == aws_apigatewayv2_api.api.id &&
      aws_cloudwatch_metric_alarm.api_gateway_latency.metric_name == "Latency" &&
      aws_cloudwatch_metric_alarm.api_gateway_latency.extended_statistic == "p95" &&
      aws_cloudwatch_metric_alarm.api_gateway_latency.threshold == 5000 &&
      aws_cloudwatch_metric_alarm.api_gateway_latency.datapoints_to_alarm == 2 &&
      aws_cloudwatch_metric_alarm.api_gateway_latency.evaluation_periods == 3
    )
    error_message = "Use HTTP API v2 server errors and sustained p95 latency."
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.lambda_throttles["api"].dimensions.FunctionName == aws_lambda_function.api.function_name &&
      aws_cloudwatch_metric_alarm.lambda_throttles["cleanup"].dimensions.FunctionName == aws_lambda_function.cleanup.function_name &&
      alltrue([for alarm in aws_cloudwatch_metric_alarm.lambda_throttles : alarm.metric_name == "Throttles"])
    )
    error_message = "Monitor throttles separately for each function sharing the regional pool."
  }

  assert {
    condition = (
      aws_sqs_queue.cleanup_failures.sqs_managed_sse_enabled &&
      aws_sqs_queue.cleanup_failures.message_retention_seconds == 1209600 &&
      aws_sqs_queue.cleanup_failures.name != aws_sqs_queue.cleanup_dlq.name &&
      aws_lambda_function_event_invoke_config.cleanup.function_name == aws_lambda_function.cleanup.function_name &&
      aws_lambda_function_event_invoke_config.cleanup.destination_config[0].on_failure[0].destination == aws_sqs_queue.cleanup_failures.arn &&
      aws_scheduler_schedule.cleanup.target[0].dead_letter_config[0].arn == aws_sqs_queue.cleanup_dlq.arn &&
      aws_cloudwatch_metric_alarm.cleanup_failure_messages.dimensions.QueueName == aws_sqs_queue.cleanup_failures.name &&
      aws_cloudwatch_metric_alarm.cleanup_dlq_messages.dimensions.QueueName == aws_sqs_queue.cleanup_dlq.name &&
      aws_cloudwatch_metric_alarm.cleanup_destination_delivery_failures.metric_name == "DestinationDeliveryFailures"
    )
    error_message = "Keep Scheduler delivery and Lambda execution failures separate and monitor failure record delivery."
  }

  assert {
    condition = anytrue([
      for statement in data.aws_iam_policy_document.cleanup_lambda.statement :
      statement.actions == toset(["sqs:SendMessage"]) && statement.resources == toset([aws_sqs_queue.cleanup_failures.arn])
    ])
    error_message = "Grant the cleanup role send access scoped to the Lambda failure queue."
  }

  assert {
    condition = toset(values(jsondecode(aws_apigatewayv2_stage.default.access_log_settings[0].format))) == toset([
      "$context.requestId", "$context.requestTime", "$context.httpMethod", "$context.status",
      "$context.responseLength", "$context.responseLatency", "$context.integration.latency",
      "$context.integration.requestId", "$context.integration.integrationStatus", "$context.integration.status"
    ])
    error_message = "Restrict access logs to approved request metadata and integration timing."
  }
}
