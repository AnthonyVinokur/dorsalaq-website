import { withTelemetry } from "../lib/telemetry.mjs";
import {
  answerQuestion,
  AIServiceError
} from "../lib/ai-service.mjs";

import {
  readQuestion,
  RequestValidationError
} from "../lib/request-validation.mjs";

import {
  createClientId,
  isPublicEnabled,
  reservePublicQuota,
  PublicAccessError
} from "../lib/public-access.mjs";

export function createPublicHandler({
  getEnv = name => Netlify.env.get(name),
  reserveQuota = reservePublicQuota,
  answer = answerQuestion
} = {}) {

  return async function handler(request, context) {
    const headers = {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    };

    const reply = (status, body, extraHeaders = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: {
          ...headers,
          ...extraHeaders
        }
      });

    if (request.method !== "POST") {
      return reply(405, {
        error: "method_not_allowed"
      }, {
        allow: "POST"
      });
    }

    if (!isPublicEnabled(
      getEnv("DORSALAQ_PUBLIC_AI_ENABLED")
    )) {
      return reply(503, {
        error: "public_ai_disabled"
      });
    }

    let question;

    try {
      question = await readQuestion(request);
    } catch (error) {
      if (error instanceof RequestValidationError) {
        return reply(error.status, {
          error: error.code
        });
      }

      return reply(400, {
        error: "invalid_body"
      });
    }

    let clientId;

    try {
      // Use platform-provided identity only.
      // Never trust visitor-supplied forwarding headers.
      clientId = createClientId(
        context?.ip,
        getEnv("DORSALAQ_CLIENT_ID_SECRET")
      );
    } catch {
      return reply(503, {
        error: "client_identity_unavailable"
      });
    }

    const apiKey = getEnv("DORSALAQ_PUBLIC_OPENAI_API_KEY");

    if (!apiKey) {
      return reply(503, {
        error: "ai_not_configured"
      });
    }

    const model =
      getEnv("DORSALAQ_PUBLIC_AI_MODEL") ||
      "gpt-4o-mini";

    let quota;

    try {
      quota = await reserveQuota({
        clientId,
        redisUrl: getEnv("UPSTASH_REDIS_REST_URL"),
        redisToken: getEnv("UPSTASH_REDIS_REST_TOKEN")
      });

    } catch (error) {
      if (error instanceof PublicAccessError) {
        return reply(error.status, {
          error: error.code
        });
      }

      return reply(503, {
        error: "quota_service_unavailable"
      });
    }

    if (quota?.allowed === false) {
      return reply(429, {
        error: "rate_limit_exceeded",
        reason: quota.reason
      });
    }

    if (quota?.allowed !== true) {
      return reply(503, {
        error: "invalid_quota_response"
      });
    }

    try {
      const result = await answer(question, {
        apiKey,
        model
      });

      return reply(200, {
        response: result.response,
        answer_status: result.answer_status,
        knowledge_version: result.knowledge_version,
        retrieved_sources: result.retrieved_sources,
        disclaimer:
          "AI-generated information may be inaccurate. " +
          "Do not use it for diving safety decisions."
      });

    } catch (error) {
      if (error instanceof AIServiceError) {
        return reply(error.status, {
          error: error.code
        });
      }

      return reply(500, {
        error: "internal_service_error"
      });
    }
  };
}

export default withTelemetry(createPublicHandler());

export const config = {
  path: "/api/ask-dorsalaq-public"
};
