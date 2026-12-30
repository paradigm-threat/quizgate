/**
 * Volunteer / community curator auth. Separate from parent Bearer and ops break-glass.
 * Without a configured token, volunteer MCP tools stay hidden.
 */
import { timingSafeEqual } from "node:crypto";

export function communityTokenConfigured() {
  return Boolean(resolveCommunityToken());
}

export function resolveCommunityToken() {
  return (
    process.env.QUIZGATE_VOLUNTEER_TOKEN?.trim() ||
    process.env.QUIZGATE_COMMUNITY_CURATOR_TOKEN?.trim() ||
    ""
  );
}

function tokenMatches(got, want) {
  if (!got || !want) return false;
  const a = Buffer.from(String(got));
  const b = Buffer.from(String(want));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isCommunityAuthorized(reqOrHeaders) {
  const secret = resolveCommunityToken();
  if (!secret) return false;
  const headers = reqOrHeaders?.headers || reqOrHeaders || {};
  const auth = headers.authorization || headers.Authorization || "";
  if (!String(auth).startsWith("Bearer ")) return false;
  const token = String(auth).slice(7).trim();
  return tokenMatches(token, secret);
}
