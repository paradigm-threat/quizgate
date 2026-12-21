/**
 * Parent-owned MCP (Streamable HTTP JSON-RPC) for QuizGate Intake.
 * Auth: Parent Admin Bearer (UUID-scoped). Ops secret for fleet tools only.
 */
import { readFileSync } from "node:fs";
import { sessionFromAuthHeader } from "./adminAuth.mjs";
import { isOpsAuthorized, opsSecretConfigured } from "./opsAuth.mjs";
import {
  listPending,
  listPendingForUuid,
  pendingCount,
  pendingCountForUuid,
} from "./queue.mjs";
import {
  listDayBatchesForUuid,
  readDayBatch,
  assertDayKey,
  normalizeDevice,
  countsConsistency,
} from "./dayBatch.mjs";
import { mergeCountMap, deriveContentHints, graphFromIndex, DEFAULT_PACK_GRAPH } from "../../site/admin/basicCuration.js";
import { loadProfile, emptyProfile, isUuid, readAnalysis } from "./userStore.mjs";
import { drainOnce, drainOnceForUuid, scoreReadiness } from "../batch/drain.mjs";
import { bunnyConfigured, getDayBatchInbox } from "./bunnyInbox.mjs";
import {
  callFeedbackTool,
  feedbackRoleFromHeaders,
  feedbackToolNames,
  feedbackToolsForRole,
} from "./feedbackMcp.mjs";

/** Default when client omits protocolVersion. */
export const MCP_PROTOCOL = "2024-11-05";
/** Versions we accept and will echo back on initialize. */
export const MCP_PROTOCOL_SUPPORTED = ["2025-03-26", "2024-11-05"];
export const MCP_SERVER_INFO = {
  name: "quizgate-intake",
  version: "1.0.0",
};
export const MCP_WWW_AUTHENTICATE = 'Bearer realm="quizgate-mcp"';

function isJsonRpcNotification(rpc) {
  if (!rpc || typeof rpc !== "object") return false;
  if (!Object.prototype.hasOwnProperty.call(rpc, "id")) return true;
  if (rpc.id === undefined) return true;
  const method = String(rpc.method || "");
  return method.startsWith("notifications/");
}

function unauthorizedResult(id) {
  return {
    httpStatus: 401,
    headers: { "WWW-Authenticate": MCP_WWW_AUTHENTICATE },
    body: {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32001, message: "unauthorized" },
    },
  };
}

function loadPublishedPackGraph() {
  try {
    const index = new URL("../../site/curricula/index.json", import.meta.url);
    return graphFromIndex(JSON.parse(readFileSync(index, "utf8")));
  } catch {
    return DEFAULT_PACK_GRAPH;
  }
}

const publishedPackGraph = loadPublishedPackGraph();

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const PARENT_TOOLS = [
  {
    name: "health",
    description:
      "Auth check for this parent account: pending curation jobs for your UUID only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "my_stats",
    description:
      "Lean profile + recent day-batch rollups for your UUID (Parent Admin stats). profile.analysis is the gateway analyzer's level-up proposal from the tip; live_readiness adds pack/mix hints. live_readiness.level_up reports the effective level thresholds, observed counts, and reasons. Pack mastery is separate from level advancement. window.by_* are summed over returned days whose by_format total matches today.asked (others listed in window.breakdown_excluded_days); window covers the last N stored day records; profile.analysis uses the last 7; live_readiness.score = accuracy_pct/100 on accuracy_basis; profile.updated_at_ms is settings-only; counts use first_try / missed per question (retries count once), right/wrong stay as solved / wrong taps.",
    inputSchema: {
      type: "object",
      properties: {
        days: {
          type: "number",
          description: "Max day-batches to return (default 14, max 30)",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "my_day_batch",
    description: "One day-batch JSON for your UUID (tip day file; legacy mirror / Bunny history if missing).",
    inputSchema: {
      type: "object",
      properties: {
        day: {
          type: "string",
          description: "Stats day YYYY-MM-DD",
        },
      },
      required: ["day"],
      additionalProperties: false,
    },
  },
  {
    name: "my_pending",
    description: "Pending Intake jobs for your UUID only (lean summaries).",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max jobs (default 32, max 32)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "curate_mine",
    description:
      "Drain/curate pending jobs for your UUID only. Routine progress stays done_empty (no tip commit). Report level-up proposals; do not invent tip writes.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Max jobs to process (default 16, max 32)",
        },
      },
      additionalProperties: false,
    },
  },
];

const OPS_TOOLS = [
  {
    name: "queue_pending_all",
    description: "Ops break-glass: list fleet pending jobs (lean).",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number" } },
      additionalProperties: false,
    },
  },
  {
    name: "drain_all",
    description: "Ops break-glass: drain fleet pending (same as quizgate-batch).",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number" } },
      additionalProperties: false,
    },
  },
];

export function parentToolCount() {
  return PARENT_TOOLS.length;
}

export function mcpHealthPublic() {
  return {
    ok: true,
    mcpEnabled: true,
    toolCount: PARENT_TOOLS.length,
    protocol: MCP_PROTOCOL,
    auth: "parent_admin_bearer",
    // submit_feedback needs no Authorization header at all.
    publicTools: ["submit_feedback"],
    host: "api.quizgate.app",
  };
}

/** Back to the day-batch vocabulary (shown/correct/wrong/skipped/first_try/missed). */
function shownShape(map) {
  if (!map) return undefined;
  const out = {};
  for (const [id, c] of Object.entries(map)) {
    out[id] = {
      shown: c.asked,
      correct: c.right,
      wrong: c.wrong,
      skipped: c.skipped,
      first_try: c.first_try,
      missed: c.missed,
    };
  }
  return out;
}

function leanJob(job) {
  const p = job.payload || {};
  const today = p.today || {};
  return {
    id: job.id,
    type: job.type,
    user_uuid: job.user_uuid,
    day: p.day || null,
    created_at_ms: job.created_at_ms,
    asked: today.asked,
    right: today.right,
    wrong: today.wrong,
    skipped: today.skipped,
    payload_ref: p.payload_ref || p.bunny_path || null,
  };
}

function leanDayBatch(rec) {
  if (!rec) return null;
  const t = rec.today || {};
  return {
    day: rec.day,
    curriculum_id: rec.curriculum_id,
    sync_count: rec.sync_count,
    // legacy Intake mirror = receive time; gateway tip day = commit time (second precision).
    // Different writers, so ordering across days is not a bucketing signal.
    received_at_ms: rec.received_at_ms ?? rec.updated_at_ms,
    source: rec.received_at_ms != null ? "legacy_intake" : "tip",
    today: {
      asked: t.asked,
      right: t.right,
      wrong: t.wrong,
      skipped: t.skipped,
      asked_lock: t.asked_lock,
      asked_play: t.asked_play,
      // Per-question counters (undefined for days recorded by older clients).
      solved: t.solved,
      wrong_taps: t.wrong_taps,
      first_try: t.first_try,
      missed: t.missed,
    },
    by_format: rec.by_format || undefined,
    by_curriculum: rec.by_curriculum || undefined,
    by_template: rec.by_template || undefined,
    counts_consistent: rec.counts_consistent,
    shown_total: rec.shown_total,
    // Re-normalized on read so days stored before the casing fix match ("samsung" → "Samsung").
    device: rec.device ? normalizeDevice(rec.device) || rec.device : undefined,
  };
}

function toolResult(obj, isError = false) {
  // Compact text (no pretty-print) — structuredContent already has the object;
  // indentation roughly doubles token use on large my_stats payloads.
  return {
    content: [{ type: "text", text: JSON.stringify(obj) }],
    structuredContent: obj,
    isError: Boolean(isError),
  };
}

function resolvePrincipal(headers) {
  if (isOpsAuthorized(headers)) {
    return { ok: true, role: "ops", uuid: null };
  }
  const authHeader = headers.authorization || headers.Authorization;
  // No credentials at all: public principal (submit_feedback only).
  if (!authHeader || !String(authHeader).trim()) {
    return { ok: true, role: "public", uuid: null };
  }
  const feedbackRole = feedbackRoleFromHeaders(headers);
  if (feedbackRole) return { ok: true, role: feedbackRole, uuid: null };
  const session = sessionFromAuthHeader(authHeader);
  if (!session?.uuid) {
    return { ok: false, error: "unauthorized", status: 401 };
  }
  return { ok: true, role: "parent", uuid: String(session.uuid).toLowerCase() };
}

async function callParentTool(name, args, uuid) {
  const a = args && typeof args === "object" ? args : {};
  switch (name) {
    case "health": {
      const n = pendingCountForUuid(uuid);
      return toolResult({
        ok: true,
        user_uuid: uuid,
        pending_jobs: n,
        needs_curation: n > 0,
        tip_writer: "quizgate-batch",
      });
    }
    case "my_stats": {
      const lim = Math.min(30, Math.max(1, Number(a.days) || 14));
      const profile = loadProfile(uuid) || emptyProfile(uuid);
      const rawDays = listDayBatchesForUuid(uuid, lim);
      const days = rawDays.map(leanDayBatch);
      // Live readiness from day-batches (tip readiness stays 0 when drain is done_empty).
      const window = { asked: 0, right: 0, wrong: 0, skipped: 0, first_try: 0, missed: 0 };
      for (const d of rawDays) {
        const t = d?.today || {};
        window.asked += Number(t.asked) || 0;
        window.right += Number(t.right) || 0;
        window.wrong += Number(t.wrong) || 0;
        window.skipped += Number(t.skipped) || 0;
        window.first_try += Number(t.first_try) || 0;
        window.missed += Number(t.missed) || 0;
      }
      // Window rollups by format / pack / template (sum of the per-day maps). A day whose
      // by_format shown total disagrees with today.asked came from two different device
      // snapshots (e.g. a first-of-day record taken as the first ask was displayed); its
      // breakdowns are left out so every window.by_* total equals the asked of the days it
      // covers. Those days are listed in window.breakdown_excluded_days.
      const breakdownDays = [];
      const breakdownExcluded = [];
      for (const d of rawDays) {
        const c = countsConsistency(d?.today, d?.by_format);
        if (c && !c.counts_consistent) {
          breakdownExcluded.push({
            day: d.day,
            asked: Number(d?.today?.asked) || 0,
            by_format_shown: c.shown_total,
          });
        } else {
          breakdownDays.push(d);
        }
      }
      const windowMaps = {
        by_format: mergeCountMap(breakdownDays, "by_format"),
        by_curriculum: mergeCountMap(breakdownDays, "by_curriculum"),
        by_template: mergeCountMap(breakdownDays, "by_template"),
      };
      const live_readiness = scoreReadiness(
        window,
        null,
        profile.settings || {},
        {
          curriculum_id: profile.curriculum_id,
          by_curriculum: windowMaps.by_curriculum,
          graph: publishedPackGraph,
        },
      );
      const live_hints = deriveContentHints(windowMaps);
      const analysis = readAnalysis(uuid);
      const readAnalysisDays = analysis?.window_days;
      return toolResult({
        user_uuid: uuid,
        profile: {
          curriculum_id: profile.curriculum_id,
          // Gateway analyzer output (users/<uuid>/analysis.json): level-up PROPOSAL only,
          // refreshed on every accepted upload. live_readiness adds pack/mix hints on top.
          analysis,
          settings: profile.settings,
          content_hints: profile.content_hints,
          // Last change to the standing profile (settings / admin), NOT the last stats upload.
          // Stats freshness: profile.analysis.updated_at_ms and days[].received_at_ms.
          updated_at_ms: profile.updated_at_ms,
          settings_updated_at_ms: profile.updated_at_ms,
          analysis_window_days: Array.isArray(readAnalysisDays) ? readAnalysisDays.length : null,
          admin: {
            ai_enabled: Boolean(profile.admin?.ai_enabled || profile.remote_ai),
            human_enabled: Boolean(profile.admin?.human_enabled),
            has_email: Boolean(profile.admin?.email_hash),
          },
        },
        live_readiness,
        // Derived from window.by_template / by_format: frustrating:* / strong:* (hints only).
        live_hints,
        window: {
          ...window,
          // The window is the last `days` stored day records (active days, not calendar days);
          // profile.analysis uses the last 7 such records, live_readiness uses all of these.
          days: rawDays.length,
          from: rawDays[0]?.day ?? null,
          to: rawDays[rawDays.length - 1]?.day ?? null,
          breakdown_excluded_days: breakdownExcluded,
          by_format: shownShape(windowMaps.by_format),
          by_curriculum: shownShape(windowMaps.by_curriculum),
          by_template: shownShape(windowMaps.by_template),
        },
        days,
      });
    }
    case "my_day_batch": {
      let day;
      try {
        day = assertDayKey(a.day);
      } catch {
        return toolResult({ error: "invalid_day" }, true);
      }
      if (!DAY_RE.test(day)) {
        return toolResult({ error: "invalid_day" }, true);
      }
      // Tip day first (gateway-written), then legacy mirror, then read-only Bunny history.
      let rec = readDayBatch(uuid, day);
      if (!rec && bunnyConfigured()) {
        rec = await getDayBatchInbox(uuid, day);
      }
      if (!rec) return toolResult({ error: "not_found", day, user_uuid: uuid }, true);
      // Lean only — full day.json was duplicating payload size for agents.
      return toolResult({ user_uuid: uuid, batch: leanDayBatch(rec) });
    }
    case "my_pending": {
      const lim = Math.min(32, Math.max(1, Number(a.limit) || 32));
      const jobs = listPendingForUuid(uuid, lim).map(leanJob);
      return toolResult({
        user_uuid: uuid,
        count: jobs.length,
        pending_total: pendingCountForUuid(uuid),
        jobs,
      });
    }
    case "curate_mine": {
      const lim = Math.min(32, Math.max(1, Number(a.limit) || 16));
      const out = await drainOnceForUuid(uuid, lim);
      // Never expose fleet pending counts on a parent Bearer.
      return toolResult({
        ok: true,
        drained: out.drained,
        user_uuid: out.user_uuid,
        pending_left: out.pending_left,
        results: out.results,
        note: "Routine progress_sync/intake_gather default to done_empty; standing tip changes need Parent Admin.",
      });
    }
    default:
      return null;
  }
}

async function callOpsTool(name, args) {
  const a = args && typeof args === "object" ? args : {};
  switch (name) {
    case "queue_pending_all": {
      const lim = Math.min(64, Math.max(1, Number(a.limit) || 32));
      const jobs = listPending(lim).map(leanJob);
      return toolResult({
        count: jobs.length,
        pending_total: pendingCount(),
        jobs,
      });
    }
    case "drain_all": {
      const lim = Math.min(32, Math.max(1, Number(a.limit) || 16));
      const out = await drainOnce(lim);
      return toolResult({ ok: true, ...out });
    }
    default:
      return null;
  }
}

function toolsListForPrincipal(principal) {
  switch (principal.role) {
    case "ops":
      return [...PARENT_TOOLS, ...OPS_TOOLS, ...feedbackToolsForRole("ops")];
    case "parent":
      return [...PARENT_TOOLS, ...feedbackToolsForRole("parent")];
    default:
      // public / triage / dev: feedback tools only
      return feedbackToolsForRole(principal.role);
  }
}

/**
 * Handle one JSON-RPC request object.
 * @returns {{ httpStatus: number, body?: object, empty?: boolean, headers?: Record<string,string> }}
 */
export async function handleMcpRpc(rpc, headers = {}, meta = {}) {
  if (!rpc || typeof rpc !== "object") {
    return {
      httpStatus: 400,
      body: { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse_error" } },
    };
  }

  // JSON-RPC notifications (no id) / MCP notifications/* → 202 empty body.
  if (isJsonRpcNotification(rpc)) {
    return { httpStatus: 202, empty: true };
  }

  const id = rpc.id ?? null;
  const method = rpc.method;

  if (method === "initialize") {
    const requested = String(rpc.params?.protocolVersion || "").trim();
    const protocolVersion = MCP_PROTOCOL_SUPPORTED.includes(requested)
      ? requested
      : MCP_PROTOCOL;
    return {
      httpStatus: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: MCP_SERVER_INFO,
        },
      },
    };
  }

  if (method === "ping") {
    return { httpStatus: 200, body: { jsonrpc: "2.0", id, result: {} } };
  }

  if (method === "tools/list") {
    const principal = resolvePrincipal(headers);
    if (!principal.ok) return unauthorizedResult(id);
    return {
      httpStatus: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: { tools: toolsListForPrincipal(principal) },
      },
    };
  }

  if (method === "tools/call") {
    const principal = resolvePrincipal(headers);
    if (!principal.ok) return unauthorizedResult(id);
    const name = rpc.params?.name;
    const args = rpc.params?.arguments || rpc.params?.args || {};
    if (!name || typeof name !== "string") {
      return {
        httpStatus: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: toolResult({ error: "missing_tool_name" }, true),
        },
      };
    }

    if (feedbackToolNames().has(name)) {
      const fb = await callFeedbackTool(name, args, {
        role: principal.role,
        uuid: principal.uuid,
        ip: meta.ip,
      });
      const body = { jsonrpc: "2.0", id, result: toolResult(fb.obj, fb.isError) };
      if (fb.retryAfterSecs) {
        return {
          httpStatus: 429,
          headers: { "Retry-After": String(fb.retryAfterSecs) },
          body,
        };
      }
      return { httpStatus: 200, body };
    }

    if (principal.role === "public" || principal.role === "triage" || principal.role === "dev") {
      return {
        httpStatus: 200,
        body: { jsonrpc: "2.0", id, error: { code: -32601, message: "unknown_tool" } },
      };
    }

    if (principal.role === "ops") {
      const ops = await callOpsTool(name, args);
      if (ops) {
        return { httpStatus: 200, body: { jsonrpc: "2.0", id, result: ops } };
      }
      // Ops may also call parent tools if they pass user_uuid — not supported;
      // ops uses drain_all / queue_pending_all only for fleet.
      return {
        httpStatus: 200,
        body: {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: "unknown_tool" },
        },
      };
    }

    if (!isUuid(principal.uuid)) {
      return {
        httpStatus: 401,
        body: {
          jsonrpc: "2.0",
          id,
          error: { code: -32001, message: "unauthorized" },
        },
      };
    }

    const parent = await callParentTool(name, args, principal.uuid);
    if (!parent) {
      return {
        httpStatus: 200,
        body: {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: "unknown_tool" },
        },
      };
    }
    return { httpStatus: 200, body: { jsonrpc: "2.0", id, result: parent } };
  }

  return {
    httpStatus: 200,
    body: {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `method_not_found:${method}` },
    },
  };
}

/**
 * Express-style handler pieces for Intake server.
 * @returns {{ handled: boolean, httpStatus?: number, body?: object, empty?: boolean, headers?: Record<string,string> }}
 */
export async function handleMcpHttp(method, url, headers, rawBody, meta = {}) {
  if (method === "OPTIONS" && url.pathname === "/mcp") {
    return {
      handled: true,
      httpStatus: 204,
      empty: true,
      headers: { Allow: "POST, OPTIONS, DELETE" },
    };
  }
  // Streamable HTTP clients probe GET /mcp for SSE. We only serve POST JSON-RPC
  // (+ ?health=1). Return 405 (not 404) so clients do not treat the path as missing.
  if (method === "GET" && url.pathname === "/mcp") {
    if (url.searchParams.get("health") === "1") {
      return { handled: true, httpStatus: 200, body: mcpHealthPublic() };
    }
    return {
      handled: true,
      httpStatus: 405,
      empty: true,
      headers: { Allow: "POST, OPTIONS, DELETE" },
    };
  }
  if (method === "DELETE" && url.pathname === "/mcp") {
    return { handled: true, httpStatus: 204, empty: true };
  }
  if (method === "POST" && url.pathname === "/mcp") {
    let rpc;
    try {
      rpc = JSON.parse(rawBody?.toString?.("utf8") || "{}");
    } catch {
      return {
        handled: true,
        httpStatus: 400,
        body: {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "parse_error" },
        },
      };
    }
    if (Array.isArray(rpc)) {
      // Batch: if every item is a notification → 202 empty; else JSON array of responses.
      const results = [];
      let allNotify = true;
      for (const item of rpc) {
        const one = await handleMcpRpc(item, headers, meta);
        if (!one.empty) allNotify = false;
        if (one.body !== undefined) results.push(one.body);
      }
      if (allNotify) {
        return { handled: true, httpStatus: 202, empty: true };
      }
      return { handled: true, httpStatus: 200, body: results };
    }
    const one = await handleMcpRpc(rpc, headers, meta);
    return {
      handled: true,
      httpStatus: one.httpStatus,
      body: one.body,
      empty: one.empty,
      headers: one.headers,
    };
  }
  return { handled: false };
}

export { opsSecretConfigured, resolvePrincipal as resolveMcpPrincipal };
