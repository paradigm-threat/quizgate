/**
 * Ops break-glass auth for fleet queue listing / full drain.
 * Parent MCP uses admin session Bearer (adminAuth); ops is separate.
 */

export function opsSecretConfigured() {
  return Boolean(
    process.env.QUIZGATE_OPS_SECRET?.trim() ||
      process.env.QUIZGATE_MCP_OPS_TOKEN?.trim(),
  );
}

export function resolveOpsSecret() {
  return (
    process.env.QUIZGATE_OPS_SECRET?.trim() ||
    process.env.QUIZGATE_MCP_OPS_TOKEN?.trim() ||
    ""
  );
}

/** True when Authorization Bearer or x-ops-secret matches the configured secret. */
export function isOpsAuthorized(reqOrHeaders) {
  const secret = resolveOpsSecret();
  if (!secret) return false;
  const headers = reqOrHeaders?.headers || reqOrHeaders || {};
  const opsHeader = headers["x-ops-secret"] || headers["X-Ops-Secret"];
  if (opsHeader && String(opsHeader) === secret) return true;
  const auth = headers.authorization || headers.Authorization || "";
  if (String(auth).startsWith("Bearer ")) {
    const token = String(auth).slice(7).trim();
    if (token && token === secret) return true;
  }
  return false;
}
