/**
 * Relay gateway client for the quizgate-users tip (MCP tools from quizgate-users/mcp.yaml).
 * The gateway is the only committer: tablets call batch_stats, Intake calls admin_put_profile.
 * Contract: relay-gateway/docs/USER_BATCH.md.
 *
 * Env:
 *   QUIZGATE_GATEWAY_URL          https://<gateway>/api/mcp/quizgate-users
 *   QUIZGATE_GATEWAY_ADMIN_TOKEN  admin_put_profile token (Intake/drain only; never in the APK)
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function gatewayUrl() {
  return String(process.env.QUIZGATE_GATEWAY_URL || "").trim();
}

export function gatewayConfigured() {
  return Boolean(gatewayUrl() && process.env.QUIZGATE_GATEWAY_ADMIN_TOKEN);
}

/** Extract the tool payload from a JSON-RPC response; throw on tool errors. */
export function unwrapToolResult(rpc) {
  const result = rpc?.result;
  if (!result) throw new Error(rpc?.error?.message || "gateway_bad_response");
  const data =
    result.structuredContent ??
    (() => {
      try {
        return JSON.parse(result.content?.[0]?.text || "null");
      } catch {
        return null;
      }
    })();
  if (result.isError) {
    const err = new Error(result.content?.[0]?.text || "gateway_tool_error");
    err.data = data;
    err.rateLimited = data?.error === "rate_limited";
    throw err;
  }
  return data;
}

/**
 * @param {string} name tool name
 * @param {object} args tool arguments
 * @param {{user?: string, token?: string, url?: string, fetchImpl?: Function}} [opts]
 */
export async function callTool(name, args, opts = {}) {
  const url = opts.url || gatewayUrl();
  if (!url) throw new Error("gateway_not_configured");
  const headers = { "content-type": "application/json", accept: "application/json" };
  const token = opts.token ?? process.env.QUIZGATE_GATEWAY_ADMIN_TOKEN;
  if (token) headers.authorization = `Bearer ${token}`;
  headers["x-relay-branch"] = process.env.QUIZGATE_GATEWAY_BRANCH || "users";
  if (opts.user) headers["x-relay-user"] = opts.user;
  const res = await (opts.fetchImpl || fetch)(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args || {} },
    }),
  });
  const text = await res.text();
  let rpc;
  try {
    rpc = JSON.parse(text);
  } catch {
    throw new Error(`gateway_http_${res.status}`);
  }
  return unwrapToolResult(rpc);
}

/** Synchronous call for the sync drain/userStore paths (runs this file in a child node). */
export function callToolSync(name, args, opts = {}) {
  const out = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--call"], {
    input: JSON.stringify({ name, args, user: opts.user }),
    encoding: "utf8",
    timeout: 30_000,
  });
  if (out.error) throw out.error;
  let parsed;
  try {
    parsed = JSON.parse(out.stdout || "null");
  } catch {
    throw new Error(`gateway_child_failed: ${String(out.stderr || "").slice(0, 200)}`);
  }
  if (!parsed?.ok) {
    const err = new Error(parsed?.error || "gateway_tool_error");
    err.rateLimited = Boolean(parsed?.rateLimited);
    throw err;
  }
  return parsed.data;
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--call") {
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => (input += c));
  process.stdin.on("end", async () => {
    try {
      const { name, args, user } = JSON.parse(input || "{}");
      const data = await callTool(name, args, { user });
      process.stdout.write(JSON.stringify({ ok: true, data }));
    } catch (e) {
      process.stdout.write(
        JSON.stringify({ ok: false, error: String(e?.message || e), rateLimited: Boolean(e?.rateLimited) }),
      );
    }
  });
}
