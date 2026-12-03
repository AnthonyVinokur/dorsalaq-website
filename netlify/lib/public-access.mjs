import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export const PUBLIC_LIMITS = Object.freeze({
  perMinute: 3,
  perDay: 20,
  globalPerDay: 100
});

export const PRODUCTION_NAMESPACE = "public-v1";

export class PublicAccessError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.name = "PublicAccessError";
    this.code = code;
    this.status = status;
  }
}

// Check every quota before incrementing any counter.
// Redis executes the script atomically.
export const QUOTA_SCRIPT = `
local minute = tonumber(redis.call("GET", KEYS[1]) or "0")
local daily = tonumber(redis.call("GET", KEYS[2]) or "0")
local global = tonumber(redis.call("GET", KEYS[3]) or "0")

if minute >= tonumber(ARGV[1]) then
  return {0, "per_minute"}
end

if daily >= tonumber(ARGV[2]) then
  return {0, "per_day"}
end

if global >= tonumber(ARGV[3]) then
  return {0, "global_daily"}
end

for i = 1, 3 do
  redis.call("INCR", KEYS[i])
  redis.call("EXPIREAT", KEYS[i], tonumber(ARGV[i + 3]))
end

return {1, "allowed"}
`;

export function canonicalizeIp(ip) {
  if (
    typeof ip !== "string" ||
    ip.includes("%") ||
    !isIP(ip)
  ) {
    throw new PublicAccessError(
      "client_identity_unavailable"
    );
  }

  if (isIP(ip) === 4) {
    return ip;
  }

  const normalized = new URL(
    `http://[${ip}]/`
  ).hostname.slice(1, -1).toLowerCase();

  // Treat IPv4-mapped IPv6 addresses as IPv4.
  const mapped = normalized.match(
    /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/
  );

  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);

    return [
      high >> 8,
      high & 255,
      low >> 8,
      low & 255
    ].join(".");
  }

  return normalized;
}

export function createClientId(ip, secret) {
  if (
    typeof ip !== "string" ||
    !isIP(ip) ||
    typeof secret !== "string" ||
    secret.length < 32
  ) {
    throw new PublicAccessError(
      "client_identity_unavailable"
    );
  }

  return createHmac("sha256", secret)
    .update(canonicalizeIp(ip))
    .digest("hex");
}

export function isPublicEnabled(value) {
  return value === "true";
}

export function buildQuotaCommand(
  clientId,
  now = Date.now(),
  namespace = PRODUCTION_NAMESPACE
) {
  if (
    typeof clientId !== "string" ||
    !/^[a-f0-9]{64}$/.test(clientId) ||
    !Number.isFinite(now) ||
    now < 0
  ) {
    throw new PublicAccessError(
      "invalid_quota_input"
    );
  }

  const minute = Math.floor(now / 60000);
  const day = Math.floor(now / 86400000);

  // Shared Redis hash tag keeps the keys in one slot.
  if (
    namespace !== PRODUCTION_NAMESPACE &&
    (
      typeof namespace !== "string" ||
      !/^integration-[a-f0-9]{32}$/.test(namespace)
    )
  ) {
    throw new PublicAccessError("invalid_quota_input");
  }

  const prefix = `dorsalaq:{${namespace}}`;

  const keys = [
    `${prefix}:minute:${minute}:${clientId}`,
    `${prefix}:day:${day}:${clientId}`,
    `${prefix}:global:${day}`
  ];

  const minuteExpiry = (minute + 1) * 60 + 120;
  const dayExpiry = (day + 1) * 86400 + 120;

  return [
    "EVAL",
    QUOTA_SCRIPT,
    3,
    ...keys,
    PUBLIC_LIMITS.perMinute,
    PUBLIC_LIMITS.perDay,
    PUBLIC_LIMITS.globalPerDay,
    minuteExpiry,
    dayExpiry,
    dayExpiry
  ];
}

export async function reservePublicQuota(
  {
    clientId,
    redisUrl,
    redisToken,
    fetchImpl = globalThis.fetch,
    now = Date.now(),
    namespace = PRODUCTION_NAMESPACE
  } = {}
) {
  let url;

  try {
    url = new URL(redisUrl);

    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".upstash.io") ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      typeof redisToken !== "string" ||
      !redisToken.trim()
    ) {
      throw new Error("Invalid Redis configuration");
    }
  } catch {
    throw new PublicAccessError(
      "quota_not_configured"
    );
  }

  const command = buildQuotaCommand(clientId, now, namespace);

  let data;

  try {
    const response = await fetchImpl(
      url.origin,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${redisToken}`,
          "content-type": "application/json"
        },
        redirect: "error",
        signal: AbortSignal.timeout(3000),
        body: JSON.stringify(command)
      }
    );

    if (!response.ok) {
      console.error(JSON.stringify({
        event: "redis_quota_http_error",
        http_status: response.status
      }));

      throw new Error("Redis HTTP error");
    }

    data = await response.json();

  } catch (error) {
    console.error(JSON.stringify({
      event: "redis_quota_request_failed",
      failure_type:
        error?.name === "TimeoutError"
          ? "timeout"
          : error?.name === "AbortError"
            ? "aborted"
            : error?.name === "SyntaxError"
              ? "invalid_json"
              : error?.name === "TypeError"
                ? "transport_or_type_error"
                : "request_failed"
    }));

    throw new PublicAccessError(
      "quota_service_unavailable"
    );
  }

  if (
    data?.error ||
    !Array.isArray(data?.result) ||
    data.result.length !== 2
  ) {
    throw new PublicAccessError(
      "invalid_quota_response"
    );
  }

  const [allowed, reason] = data.result;

  if (allowed === 1 && reason === "allowed") {
    return {
      allowed: true,
      reason
    };
  }

  if (
    allowed === 0 &&
    ["per_minute", "per_day", "global_daily"]
      .includes(reason)
  ) {
    return {
      allowed: false,
      reason
    };
  }

  throw new PublicAccessError(
    "invalid_quota_response"
  );
}
