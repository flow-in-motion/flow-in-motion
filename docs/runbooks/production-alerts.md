# Production API and cleanup alerts

Use the production account in `ap-southeast-2`. Alarm names below omit
`flow-in-motion-production-`. All nine alarms notify the existing
`flow-in-motion-production-operations` SNS topic on ALARM and OK transitions.
Check that the email subscription is confirmed and that the operations owner
has received a notification before relying on email. Do not publish a test
message without coordinating with the recipient.

## Triage

Start with the alarm timestamp in UTC and the most recent deployment. Each
count alarm trips on one occurrence in five minutes. Queue alarms track the
maximum visible count over five minutes. All alarms treat missing data as
non-breaching. A quiet period can clear an alarm even if the issue persists.
Check the next real request or scheduled run before resolving the incident.

| Alarm | First checks |
| --- | --- |
| `api-gateway-5xx` | Compare client status, Lambda service status and function response in the access log. A handled HTTP 500 can leave Lambda `Errors` at zero. |
| `api-gateway-latency` | End-to-end p95 reached 5 seconds in two of three five-minute periods. Check request count, integration time, cold starts and database wait times. Revisit this initial threshold with representative traffic. |
| `api-errors` | Inspect Lambda runtime errors and timeouts in `/aws/lambda/flow-in-motion-production-api`. Check recent code and configuration changes. |
| `api-throttles`, `cleanup-throttles` | Compare peak function and regional `ConcurrentExecutions`, `UnreservedConcurrentExecutions`, duration and the current regional quota. Check other workloads sharing capacity and database connection headroom before adjusting concurrency. |
| `cleanup-errors` | Check `/aws/lambda/flow-in-motion-production-cleanup` for a later successful retry. A timeout or partial failure can occur after a database change has committed. |
| `cleanup-dlq-messages` | Scheduler failed to deliver the event. Verify the target ARN, Scheduler execution role and invocation permission. |
| `cleanup-failure-messages` | Lambda accepted the event, then retries were exhausted or the event expired. Check cleanup logs and reconcile the work below. |
| `cleanup-destination-delivery-failures` | Lambda could not store a failure record. Check queue availability, the cleanup role's `sqs:SendMessage` permission and record size. Reconstruct the failure from logs even if the queue is empty. |

In CloudWatch Logs Insights, select
`/aws/apigateway/flow-in-motion-production-http-api` and a narrow time window.
For latency incidents, remove the status filter and compare response and
integration timing. A missing integration field can indicate the request
failed before a function responded.

```text
fields @timestamp, requestId, integrationRequestId, httpMethod, status,
       lambdaServiceStatus, functionStatus, responseLatencyMs, integrationLatencyMs
| filter status like /^5/
| sort @timestamp desc
| limit 50
```

The [HTTP API metrics](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-metrics.html)
use the API ID across routes. The new [access log fields](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-logging-variables.html)
exclude IPs, paths, bodies and raw errors. Older entries can retain the prior
fields until the 14-day log retention period expires.

## Handle cleanup failures

The daily schedule targets 02:00 Australia/Sydney. Check the schedule and
last `Cleanup completed` log explicitly if a run is missing. An absent run
does not trigger an error alarm. Account for the skipped local hour when
[daylight saving time starts](https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html).

1. Identify the failed step. Scheduler allows two retries within one hour,
   then uses `flow-in-motion-production-cleanup-dlq`. After acceptance,
   [Lambda retries](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html)
   function errors twice and can retry throttles or service errors for up to
   six hours. Its [failure records](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-retain-records.html)
   go to `flow-in-motion-production-cleanup-failures`.
2. Both queues use SQS-managed encryption and retain messages for 14 days.
   Check queue depth and oldest message age first. Limit message access to
   authorized operators. Invocation records can contain payloads, error
   details and stack traces. Keep raw records and logs out of email, chat
   and tickets. Record only timestamps, request IDs, counts and disposition.
3. Correct the underlying problem. Check pending retries, subsequent runs,
   project and module deletion counts and daily snapshots with the database
   owner. The three operations run separately. A rerun recalculates the
   14-day cutoff and can permanently delete newly eligible items.
4. Avoid automatic redrive. Prefer the next scheduled run if it covers the
   missed work. Escalate missing historical snapshots separately. If a manual
   run is necessary, obtain production change approval, confirm there is no
   overlapping run and use the original schedule input
   `{"source":"flow-in-motion.archive-cleanup"}`. Never pass a failure record
   as the invocation payload.
5. Verify completion and reconcile counts before acknowledging only the
   resolved messages. Never purge either queue. Check visible and in-flight
   counts and the following scheduled run. A message being inspected may
   temporarily disappear from the visible count.
