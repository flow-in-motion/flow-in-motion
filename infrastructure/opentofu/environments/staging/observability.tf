resource "aws_cloudwatch_log_group" "lambda" {
  name              = "/aws/lambda/${local.api_function_name}"
  retention_in_days = 14
}

resource "aws_cloudwatch_log_group" "api_gateway" {
  name              = "/aws/apigateway/${aws_apigatewayv2_api.api.name}"
  retention_in_days = 14
}

resource "aws_cloudwatch_metric_alarm" "lambda" {
  for_each = toset(["Errors", "Throttles"])

  alarm_name          = "${local.api_function_name}-${lower(each.key)}"
  alarm_description   = "The staging Lambda reported ${lower(each.key)} during a five-minute window."
  namespace           = "AWS/Lambda"
  metric_name         = each.key
  dimensions          = { FunctionName = local.api_function_name }
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 1
  period              = 300
  statistic           = "Sum"
  threshold           = 1
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${aws_apigatewayv2_api.api.name}-5xx"
  alarm_description   = "The staging HTTP API returned a 5xx response during a five-minute window."
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.api.id }
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 1
  period              = 300
  statistic           = "Sum"
  threshold           = 1
  treat_missing_data  = "notBreaching"
}
