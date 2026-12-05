export const APPROVED_SOURCE_ORIGIN =
  "https://dorsalaq.dev";

export function safeSourceUrl(value) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.origin !== APPROVED_SOURCE_ORIGIN ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.href;
  } catch {
    return null;
  }
}
