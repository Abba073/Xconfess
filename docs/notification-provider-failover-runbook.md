# Notification provider failover runbook

Use this procedure for an SMTP/provider outage. It is intentionally conservative:
SMTP can accept a message and then lose the acknowledgment, so a failed send
does not always mean the recipient was not notified.

## Retry and delivery behavior

- Notification jobs use BullMQ with five attempts and exponential backoff
  starting at two seconds. After the last failed attempt, the worker copies the
  job to `notifications-dlq`.
- The queued notification processor uses `SMTP_HOST`, `SMTP_PORT`,
  `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASS`. Its direct SMTP sender does not
  use the separate `MAIL_FALLBACK_HOST` provider circuit breaker.
- The `EmailService` path uses `MAIL_HOST` and optional `MAIL_FALLBACK_HOST`.
  It retries through the fallback immediately after a primary send error;
  a successful fallback is treated as delivered. Its circuit breaker uses
  `CB_FAILURE_THRESHOLD` (default 3), `CB_COOLDOWN_SECONDS` (default 60), and
  `CB_PROBE_SUCCESS_THRESHOLD` (default 2).

Do not assume changing `MAIL_FALLBACK_HOST` reroutes queued notifications.
Confirm the affected path before changing provider configuration.

## Triage and decision

1. Check queue failure/retry/DLQ counters and the provider's delivery events.
   Do not include addresses, message bodies, credentials, or raw provider
   responses in incident notes.
2. Classify the result:
   - **Transient, known-not-accepted:** correct connectivity or provider
     configuration and let the existing retry policy run.
   - **Ambiguous acceptance/timeout:** do not manually replay the job. Check
     the provider's message/event history first; if delivery cannot be
     determined, escalate for a recipient-safe decision rather than risking a
     duplicate private notification.
   - **Confirmed provider outage:** coordinate a maintenance window, switch
     only the affected path's provider settings, and restart/redeploy through
     the normal deployment process. If the application must reject writes during
     the change, use the [application maintenance mode runbook](operational-resilience-runbook.md#6-application-maintenance-mode-616).
     Do not copy secrets into tickets or logs.
3. If both primary and fallback fail on the `EmailService` path, allow the
   queue's normal retry/DLQ behavior to retain the failed job. Avoid repeated
   manual replays; replay only after delivery status is known and an operator
   approves the duplicate risk.

## Configuration validation and monitoring

Before applying a change, verify that required values are present without
printing their contents:

```bash
test -n "${SMTP_HOST:-}" && test -n "${SMTP_PORT:-}" && \
  test -n "${SMTP_USER:-}" && test -n "${SMTP_PASS:-}"
```

For the fallback-capable `EmailService` path:

```bash
test -n "${MAIL_HOST:-}" && test -n "${MAIL_FALLBACK_HOST:-}"
```

After deploying the configuration, use these read-only checks from an
environment with the deployment variables loaded:

```bash
curl --fail --silent --show-error "${BACKEND_URL%/}/api/health/ready" >/dev/null
if [ "${SMTP_SECURE:-false}" = true ]; then
  timeout 10 openssl s_client -connect "${SMTP_HOST}:${SMTP_PORT}" \
    -servername "$SMTP_HOST" -verify_return_error </dev/null
else
  timeout 10 openssl s_client -starttls smtp \
    -connect "${SMTP_HOST}:${SMTP_PORT}" -servername "$SMTP_HOST" \
    -verify_return_error </dev/null
fi
```

The SMTP check verifies TLS connectivity only; it does not authenticate, send
a message, or prove provider acceptance. Check provider delivery events and
application metrics separately. Repeat it with the fallback host, port, and
TLS mode when validating the fallback provider.

Use the deployment platform's secret/configuration UI; never echo or paste
secret values. After rollout, observe notification retry, failure, DLQ, and
fallback-send metrics, and check readiness plus the provider's delivery events.
Use bounded synthetic test recipients only when the operator has explicitly
approved them.

## Rollback

Restore the last known-good provider host/port/TLS configuration through the
same deployment configuration mechanism, then redeploy. For the fallback path,
remove or restore `MAIL_FALLBACK_HOST` only if that is the failed change; do
not disable a healthy fallback as a general rollback. Confirm queue retries
are draining, DLQ growth has stopped, and provider delivery events agree before
replaying any job. Do not purge queues or DLQ records as part of rollback.
