export const MAX_REQUEST_BYTES = 2048;

export class RequestValidationError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = "RequestValidationError";
    this.code = code;
    this.status = status;
  }
}

export function validateQuestion(value) {
  return (
    typeof value === "string" &&
    value.trim().length >= 3 &&
    value.length <= 400 &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  );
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
