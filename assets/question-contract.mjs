export const MIN_QUESTION_LENGTH = 3;
export const MAX_QUESTION_LENGTH = 400;
export const MAX_REQUEST_BYTES = 2048;

export function validateQuestion(value) {
  return (
    typeof value === "string" &&
    value.trim().length >= MIN_QUESTION_LENGTH &&
    value.length <= MAX_QUESTION_LENGTH &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  );
}
