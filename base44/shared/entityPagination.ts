const PAGE_SIZE = 250;
const DEFAULT_RETRIES = 4;
const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 8000;
const MAX_RETRY_AFTER_MS = 30000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function errorStatus(error) {
  const candidates = [
    error?.status,
    error?.statusCode,
    error?.response?.status,
    error?.cause?.status,
    error?.cause?.statusCode,
  ];
  for (const candidate of candidates) {
    const status = Number(candidate);
    if (Number.isInteger(status) && status >= 100 && status <= 599) return status;
  }
  return null;
}

export function isRetryableEntityError(error) {
  const status = errorStatus(error);
  if (status !== null) return status === 408 || status === 425 || status === 429 || status >= 500;

  const code = String(error?.code || error?.cause?.code || "").toUpperCase();
  if (["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"].includes(code)) {
    return true;
  }

  const message = String(error?.message || error || "").toLowerCase();
  return /rate[ -]?limit|too many requests|temporar(?:y|ily)|timed? ?out|network|fetch failed|service unavailable|bad gateway|gateway timeout/.test(message);
}

function retryAfterMs(error) {
  const headers = error?.headers || error?.response?.headers;
  let value = error?.retryAfter ?? error?.retry_after ?? error?.retryAfterMs ?? error?.retry_after_ms;
  if (value === undefined && headers) {
    value = typeof headers.get === "function"
      ? headers.get("retry-after")
      : headers["retry-after"] ?? headers["Retry-After"];
  }
  if (value === undefined || value === null || value === "") return null;

  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= 0) {
    // retryAfterMs-style fields are already milliseconds; the others follow
    // the HTTP Retry-After convention of seconds.
    const isMs = error?.retryAfterMs !== undefined || error?.retry_after_ms !== undefined;
    return Math.min(isMs ? numeric : numeric * 1000, MAX_RETRY_AFTER_MS);
  }

  const dateMs = Date.parse(String(value));
  if (Number.isFinite(dateMs)) return Math.min(Math.max(dateMs - Date.now(), 0), MAX_RETRY_AFTER_MS);
  return null;
}

export async function withEntityRetry(operation, options = {}) {
  const retries = options.retries ?? DEFAULT_RETRIES;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const wait = options.sleep || sleep;
  const random = options.random || Math.random;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      if (attempt >= retries || !isRetryableEntityError(error)) throw error;
      const exponential = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      const jittered = exponential * (0.5 + random() * 0.5);
      const delay = retryAfterMs(error) ?? jittered;
      if (delay > 0) await wait(delay);
    }
  }
}

export async function listAllRecords(entity, query = null, sort = "created_date", options = {}) {
  const rows = [];
  for (let skip = 0; ; skip += PAGE_SIZE) {
    const page = await withEntityRetry(
      () => (query ? entity.filter(query, sort, PAGE_SIZE, skip) : entity.list(sort, PAGE_SIZE, skip)),
      options,
    );
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}
