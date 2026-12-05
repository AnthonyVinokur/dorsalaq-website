import {
  validateQuestion,
  MAX_REQUEST_BYTES
} from "../../assets/question-contract.mjs";

export {
  validateQuestion,
  MAX_REQUEST_BYTES
};

export class RequestValidationError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = "RequestValidationError";
    this.code = code;
    this.status = status;
  }
}



export async function readQuestion(request) {
  const declaredSize = Number(
    request.headers.get("content-length") || 0
  );

  if (
    !Number.isSafeInteger(declaredSize) ||
    declaredSize < 0
  ) {
    throw new RequestValidationError(
      "invalid_content_length"
    );
  }

  if (declaredSize > MAX_REQUEST_BYTES) {
    throw new RequestValidationError(
      "request_too_large", 413
    );
  }

  if (!request.body) {
    throw new RequestValidationError("invalid_json");
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RequestValidationError(
          "request_too_large", 413
        );
      }

      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestValidationError) {
      throw error;
    }

    throw new RequestValidationError("invalid_body");
  } finally {
    reader.releaseLock();
  }

  let body;

  try {
    const raw = Buffer.concat(chunks);
    const text = new TextDecoder(
      "utf-8", { fatal: true }
    ).decode(raw);

    body = JSON.parse(text);
  } catch {
    throw new RequestValidationError("invalid_json");
  }

  if (!validateQuestion(body?.question)) {
    throw new RequestValidationError("invalid_question");
  }

  return body.question.trim();
}
