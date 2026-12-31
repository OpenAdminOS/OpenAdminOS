const CONNECTION_FAILURES = new Set([
  "ENOTFOUND", "EAI_AGAIN", "EAI_NONAME",
  "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/**
 * @internal For a failed fetch before any response or local deadline, with
 * redirects disabled. A retry is safe only when every address failed to
 * connect. An AggregateError may repeat just the first address's code.
 */
export function connectorFailedToConnect(error: unknown): boolean {
  function check(value: unknown, depth: number): boolean {
    if (!value || typeof value !== "object" || depth > 8) return false;
    const { name, code, syscall, cause, errors } = value as Record<string, unknown>;
    if (name === "AbortError" || name === "TimeoutError") return false;
    if (syscall !== undefined && syscall !== "connect" && syscall !== "getaddrinfo") return false;
    // Node copies ETIMEDOUT from the first address without its syscall.
    // In that case the nonempty list of child errors must prove the failure.
    const connectTimeout = code === "ETIMEDOUT" &&
      (syscall === "connect" || (syscall === undefined && Array.isArray(errors)));
    if (code !== undefined && !connectTimeout &&
        !(typeof code === "string" && CONNECTION_FAILURES.has(code))) return false;
    if (cause !== undefined && !check(cause, depth + 1)) return false;
    if (errors !== undefined) {
      if (!Array.isArray(errors) || !errors.length) return false;
      for (const entry of errors) {
        if (!check(entry, depth + 1)) return false;
      }
    }
    return code !== undefined || cause !== undefined || errors !== undefined;
  }
  return check(error, 0);
}
