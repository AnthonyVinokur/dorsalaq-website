import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

const ANSWER_STATUSES = new Set([
  "ANSWER_GENERATED",
  "MODEL_ABSTAINED",
  "INSUFFICIENT_CONTEXT"
]);

const ERROR_CODES = new Set([
  "method_not_allowed",
  "public_ai_disabled",
  "invalid_content_length",
  "invalid_json",
  "invalid_question",
  "invalid_body",
  "request_too_large",
  "client_identity_unavailable",
  "ai_not_configured",
  "quota_not_configured",
  "quota_service_unavailable",
  "invalid_quota_response",
  "invalid_quota_input",
  "rate_limit_exceeded",
  "model_provider_error",
  "model_request_failed",
  "empty_model_response",
  "internal_service_error"
]);

const QUOTA_REASONS = new Set([
  "per_minute",
  "per_day",
  "global_daily"
]);

function approved(value, allowed) {
  return allowed.has(value) ? value : null;
}

export function buildTelemetry({
  requestId,
  timestamp,
  status,
  durationMs,
  payload = {}
}) {
  return {
    schema_version: "1.0",
    event: "dorsalaq_public_request",
    request_id: requestId,
    timestamp,
    http_status: status,
    duration_ms: Math.max(0, Math.round(durationMs)),
    answer_status: approved(
      payload?.answer_status, ANSWER_STATUSES
    ),
    error_code: approved(
      payload?.error, ERROR_CODES
    ),
    quota_reason: approved(
      payload?.reason, QUOTA_REASONS
    )
  };
}

export function withTelemetry(
  handler,
  {
    logger = event => console.info(JSON.stringify(event))
  } = {}
) {
  return async function instrumentedHandler(
    request, context
  ) {
    const requestId = randomUUID();
    const timestamp = new Date().toISOString();
    const started = performance.now();

    let response;

    try {
      response = await handler(request, context);
    } catch {
      response = Response.json(
        { error: "internal_service_error" },
        {
          status: 500,
          headers: {
            "cache-control": "no-store",
            "x-content-type-options": "nosniff"
          }
        }
      );
    }

    const durationMs = performance.now() - started;

    let payload = {};

    try {
      payload = await response.clone().json();
    } catch {
      // Non-JSON responses still produce basic telemetry.
    }

    const event = buildTelemetry({
      requestId,
      timestamp,
      status: response.status,
      durationMs,
      payload
    });

    try {
      await logger(event);
    } catch {
      // Telemetry failure must not trigger another inference.
    }

    return response;
  };
}
