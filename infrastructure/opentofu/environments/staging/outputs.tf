output "api_gateway_endpoint" {
  description = "HTTPS endpoint for the staging API and staging frontend build."
  value       = aws_apigatewayv2_api.api.api_endpoint
}

output "api_function_name" {
  description = "Staging API Lambda function name."
  value       = aws_lambda_function.api.function_name
}

output "log_group_names" {
  description = "Staging CloudWatch log groups for the HTTP API and Lambda."
  value = {
    api_gateway = aws_cloudwatch_log_group.api_gateway.name
    lambda      = aws_cloudwatch_log_group.lambda.name
  }
}

output "alarm_names" {
  description = "Staging CloudWatch alarms."
  value       = concat([for alarm in aws_cloudwatch_metric_alarm.lambda : alarm.alarm_name], [aws_cloudwatch_metric_alarm.api_5xx.alarm_name])
}
