import { timingSafeEqual } from "node:crypto";

import {
  answerQuestion,
  AIServiceError
} from "../lib/ai-service.mjs";

import {
  readQuestion,
  RequestValidationError
} from "../lib/request-validation.mjs";

export {
  validateQuestion
} from "../lib/request-validation.mjs";

export default async function handler(request) {
  const headers = {
    "content-type": "application/json",
    "cache-control": "no-store",
    "access-control-allow-origin": "https://dorsalaq.dev",
    "x-content-type-options": "nosniff"
  };

  const reply = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers
    });

  if (request.method !== "POST") {
    return reply(405, {
      error: "method_not_allowed"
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

  const accessToken =
    Netlify.env.get("DORSALAQ_EVAL_TOKEN");

  if (!accessToken || accessToken.length < 32) {
    return reply(503, {
      error: "evaluation_access_not_configured"
    });
  }

  const supplied =
    request.headers.get("x-evaluation-token") || "";

  const expectedBuffer = Buffer.from(accessToken);
  const suppliedBuffer = Buffer.from(supplied);

  if (
    expectedBuffer.length !== suppliedBuffer.length ||
    !timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    return reply(401, {
      error: "unauthorized"
    });
  }

  const apiKey =
    Netlify.env.get("OPENAI_API_KEY");

  if (!apiKey) {
    return reply(503, {
      error: "ai_not_configured"
    });
  }

  const model =
    Netlify.env.get("DORSALAQ_AI_MODEL") ||
    "gpt-4o-mini";

  try {
    const result = await answerQuestion(question, {
      apiKey,
      model
    });

    return reply(200, result);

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
}

export const config = {
  path: "/api/ask-dorsalaq"
};
