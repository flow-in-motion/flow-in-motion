resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.api_function_name}"
  retention_in_days = 14
}

resource "aws_cloudwatch_log_group" "cleanup" {
  name              = "/aws/lambda/${local.cleanup_function_name}"
  retention_in_days = 14
}

resource "aws_sqs_queue" "cleanup_dlq" {
  name                      = "${local.cleanup_function_name}-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
  max_message_size          = 1048576
}

# Lambda failure records include error details. Keep them separate from the
# Scheduler DLQ, which only covers delivery to Lambda.
resource "aws_sqs_queue" "cleanup_failures" {
  name                      = "${local.cleanup_function_name}-failures"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
  max_message_size          = 1048576
}

resource "aws_sns_topic" "operations" {
  name = "${local.name_prefix}-operations"
}

resource "aws_sns_topic_subscription" "operations_email" {
  topic_arn = aws_sns_topic.operations.arn
  protocol  = "email"
  endpoint  = var.budget_notification_email
}

# HTTP API v2 emits 5xx by ApiId, including handled failures that Lambda
# counts as successful executions. No per-route metrics are required.
resource "aws_cloudwatch_metric_alarm" "api_gateway_5xx" {
  alarm_name          = "${local.api_function_name}-gateway-5xx"
  alarm_description   = "HTTP 5xx returned to a client. Compare status, lambdaServiceStatus and functionStatus in ${aws_cloudwatch_log_group.api_gateway.name}."
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    ApiId = aws_apigatewayv2_api.api.id
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "api_gateway_latency" {
  alarm_name          = "${local.api_function_name}-gateway-latency"
  alarm_description   = "HTTP p95 latency reached 5s in two periods. Compare responseLatencyMs and integrationLatencyMs in ${aws_cloudwatch_log_group.api_gateway.name}."
  namespace           = "AWS/ApiGateway"
  metric_name         = "Latency"
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 3
  datapoints_to_alarm = 2
  threshold           = 5000
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    ApiId = aws_apigatewayv2_api.api.id
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "lambda_throttles" {
  for_each = {
    api     = local.api_function_name
    cleanup = local.cleanup_function_name
  }

  alarm_name          = "${each.value}-throttles"
  alarm_description   = "Lambda throttled ${each.value}. Compare function and regional concurrent executions against the shared quota."
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    FunctionName = each.value
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "api_errors" {
  alarm_name          = "${local.api_function_name}-errors"
  alarm_description   = "API Lambda execution failed. Check ${aws_cloudwatch_log_group.api.name} for runtime errors and timeouts."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    FunctionName = local.api_function_name
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "cleanup_errors" {
  alarm_name          = "${local.cleanup_function_name}-errors"
  alarm_description   = "Cleanup Lambda execution failed. Check ${aws_cloudwatch_log_group.cleanup.name} for retries and completion before intervening."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    FunctionName = local.cleanup_function_name
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "cleanup_dlq_messages" {
  alarm_name          = "${local.cleanup_function_name}-dlq-messages"
  alarm_description   = "Scheduler could not deliver cleanup to Lambda. Check the scheduler role and target, then inspect ${aws_sqs_queue.cleanup_dlq.name}."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    QueueName = aws_sqs_queue.cleanup_dlq.name
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "cleanup_failure_messages" {
  alarm_name          = "${local.cleanup_function_name}-failure-messages"
  alarm_description   = "Lambda exhausted cleanup retries or the event expired. Check ${aws_sqs_queue.cleanup_failures.name} and reconcile partial deletion before any rerun."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    QueueName = aws_sqs_queue.cleanup_failures.name
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}

resource "aws_cloudwatch_metric_alarm" "cleanup_destination_delivery_failures" {
  alarm_name          = "${local.cleanup_function_name}-destination-delivery-failures"
  alarm_description   = "Lambda could not send a failure record to ${aws_sqs_queue.cleanup_failures.name}. Check sqs:SendMessage, queue availability and record size."
  namespace           = "AWS/Lambda"
  metric_name         = "DestinationDeliveryFailures"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    FunctionName = local.cleanup_function_name
  }

  alarm_actions = [aws_sns_topic.operations.arn]
  ok_actions    = [aws_sns_topic.operations.arn]
}
