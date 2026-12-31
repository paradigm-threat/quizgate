/**
 * Parent-owned MCP (Streamable HTTP JSON-RPC) for QuizGate Intake.
 * Auth: Parent Admin Bearer (UUID-scoped). Ops secret for fleet tools only.
 */
import { timingSafeEqual } from "node:crypto";
import { createTransferAssistance } from "./transferAssistance.mjs";
import { readFileSync } from "node:fs";
import { sessionFromAuthHeader } from "./adminAuth.mjs";
import { familyStore } from "./familyStore.mjs";
import { isOpsAuthorized, opsSecretConfigured } from "./opsAuth.mjs";
import { isCommunityAuthorized, communityTokenConfigured } from "./communityAuth.mjs";
import { readCurationPolicy } from "./curationPolicy.mjs";
import {
  listVolunteerRequests,
  resolveVolunteerRequest,
  minimizedVolunteerView,
  claimVolunteerRequest,
  submitVolunteerProposal,
} from "./volunteerWork.mjs";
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
  deriveOutcomes,
} from "./dayBatch.mjs";
import { lookupQuestion, packFromQid } from "./catalogLookup.mjs";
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
      "Lean profile + recent day-batch rollups for your UUID (Parent Admin stats). profile.analysis is the gateway analyzer's level-up proposal from the tip; live_readiness adds pack/mix hints. live_readiness.level_up reports the effective level thresholds, observed counts, reasons, and the same window_days as this request. Pack mastery is separate from level advancement. window.by_* are summed over returned days whose by_format total matches today.asked (inconsistent days in breakdown_excluded_days; days with no by_format in breakdown_missing_days). window covers the last N stored day records (zero-ask days listed in empty_days). profile.analysis uses the last 7 records, so its accuracy can differ from live_readiness. profile.updated_at_ms is settings-only. right/solved = solved asks; wrong/wrong_taps = wrong taps (not an accuracy denominator); abandoned = shown with no solve or skip. counts_note explains why right+wrong+skipped is not asked.",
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
    name: "my_recent_questions",
    description:
      "Read-only recent asks for your UUID only. Per question: qid, pack, level, catalog prompt and choices, and aggregated outcomes (shown/correct/wrong/skipped/first_try/missed/abandoned) from stored day batches. Prompt text comes from the published pack catalog (device shuffle is not stored). Cap: last 14 stored days / 200 question ids. Does not expose other devices.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Max stored day records (default 14, max 14)" },
        limit: { type: "number", description: "Max question ids (default 200, max 200)" },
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

const COMMUNITY_TOOLS = [
  {
    name: "volunteer_health",
    description:
      "Volunteer check: how many eligible family-curation requests are currently visible. Does not return Device UUIDs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "volunteer_pending",
    description:
      "List eligible family-curation requests the volunteer may review. Returns opaque request IDs only. The volunteer chooses what to review; nothing is randomly assigned.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "Max requests (default 32, max 64)" } },
      additionalProperties: false,
    },
  },
  {
    name: "volunteer_get",
    description:
      "Read the minimized de-identified projection for one opaque request ID. Rechecks sharing, consent, and the parent curation switch.",
    inputSchema: {
      type: "object",
      properties: { request_id: { type: "string" } },
      required: ["request_id"],
      additionalProperties: false,
    },
  },
  {
    name: "volunteer_claim",
    description:
      "Claim one eligible request for review. One active lease per request. Does not change tablet settings.",
    inputSchema: {
      type: "object",
      properties: { request_id: { type: "string" } },
      required: ["request_id"],
      additionalProperties: false,
    },
  },
  {
    name: "volunteer_propose",
    description:
      "Submit a recommendation for a claimed request. The parent must accept it. Never writes standing lock settings.",
    inputSchema: {
      type: "object",
      properties: {
        request_id: { type: "string" },
        rationale: { type: "string" },
        recommendation: { type: "string" },
      },
      required: ["request_id", "rationale"],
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
      abandoned: c.abandoned,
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

const COUNTS_NOTE =
  "right/solved = asks solved; wrong/wrong_taps = wrong taps (retries included), so right + wrong + skipped is not meant to equal asked. abandoned = shown with no solve and no skip. first_try + missed counts asks, and a skip after a miss counts as skipped only.";

function leanDayBatch(rec) {
  if (!rec) return null;
  const t = rec.today || {};
  const outcomes = deriveOutcomes(t);
  const consistency = countsConsistency(t, rec.by_format);
  return {
    day: rec.day,
    curriculum_id: rec.curriculum_id,
    sync_count: rec.sync_count,
    // legacy Intake mirror = receive time; gateway tip day = commit time (second precision).
    // Different writers, so ordering across days is not a bucketing signal.
    // A multi-day upload/backfill shares one commit time; this is not per-day close time.
    received_at_ms: rec.received_at_ms ?? rec.updated_at_ms,
    received_at_note: "commit_or_receive_time_not_day_close",
    source: rec.received_at_ms != null ? "legacy_intake" : "tip",
    today: {
      asked: t.asked,
      right: t.right,
      wrong: t.wrong,
      skipped: t.skipped,
      asked_lock: t.asked_lock,
      asked_play: t.asked_play,
      // Per-question counters (undefined for days recorded by older clients).
      solved: outcomes.solved,
      wrong_taps: outcomes.wrong_taps,
      first_try: t.first_try,
      missed: t.missed,
      abandoned: outcomes.abandoned,
      still_open: outcomes.still_open,
      unresolved: outcomes.unresolved,
    },
    by_format: rec.by_format || undefined,
    by_curriculum: rec.by_curriculum || undefined,
    by_template: rec.by_template || undefined,
    counts_consistent: consistency ? consistency.counts_consistent : rec.counts_consistent,
    shown_total: consistency?.shown_total ?? rec.shown_total,
    outcome_consistent: outcomes.outcome_consistent,
    attempts_consistent: outcomes.attempts_consistent,
    app_version: rec.app_version || undefined,
    snapshot_at_ms: rec.snapshot_at_ms || undefined,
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

const ASSISTANCE_TOOLS = ["prepare_tablet_move", "tablet_move_status"].map((name) => ({
  name,
  description: name === "prepare_tablet_move"
    ? "Send the parent a QuizGate approval link for the exact tablet change they prepared. Ask only for their QuizGate support reference. The parent approves privately on QuizGate."
    : "Check the status of a tablet move using the reference the parent shared. Returns no family account details.",
  inputSchema: {
    type: "object", properties: { reference: { type: "string", pattern: "^[0-9a-f]{24}$" } },
    required: ["reference"], additionalProperties: false,
  },
}));

function isTransferStaff(header) {
  const key = process.env.QUIZGATE_TRANSFER_STAFF_TOKEN;
  if (!key || key.length < 32 || typeof header !== "string") return false;
  const expected = Buffer.from("Bearer " + key);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const assist = createTransferAssistance();

function resolvePrincipal(headers) {
  if (isOpsAuthorized(headers)) {
    return { ok: true, role: "ops", uuid: null };
  }
  const authHeader = headers.authorization || headers.Authorization;
  if (isTransferStaff(authHeader)) return { ok: true, role: "transfer_staff" };
  // No credentials at all: public principal (submit_feedback only).
  if (!authHeader || !String(authHeader).trim()) {
    return { ok: true, role: "public", uuid: null };
  }
  if (isCommunityAuthorized(headers)) {
    return { ok: true, role: "community", uuid: null };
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
      const policy = readCurationPolicy(uuid);
      return toolResult({
        ok: true,
        user_uuid: uuid,
        pending_jobs: n,
        needs_curation: n > 0,
        tip_writer: "quizgate-batch",
        curation: policy,
      });
    }
    case "my_stats": {
      const lim = Math.min(30, Math.max(1, Number(a.days) || 14));
      const profile = loadProfile(uuid) || emptyProfile(uuid);
      const rawDays = listDayBatchesForUuid(uuid, lim);
      const days = rawDays.map(leanDayBatch);
      // Live readiness from day-batches (tip readiness stays 0 when drain is done_empty).
      const window = {
        asked: 0, right: 0, wrong: 0, skipped: 0, first_try: 0, missed: 0,
        solved: 0, wrong_taps: 0, abandoned: 0, still_open: 0, unresolved: 0,
      };
      const emptyDays = [];
      for (const d of rawDays) {
        const t = d?.today || {};
        const o = deriveOutcomes(t);
        window.asked += Number(t.asked) || 0;
        window.right += Number(t.right) || 0;
        window.wrong += Number(t.wrong) || 0;
        window.skipped += Number(t.skipped) || 0;
        window.first_try += Number(t.first_try) || 0;
        window.missed += Number(t.missed) || 0;
        window.solved += o.solved;
        window.wrong_taps += o.wrong_taps;
        window.abandoned += o.abandoned;
        window.still_open += o.still_open;
        window.unresolved += o.unresolved;
        if ((Number(t.asked) || 0) === 0) emptyDays.push(d.day);
      }
      // Window rollups by format / pack / template (sum of the per-day maps). A day whose
      // by_format shown total disagrees with today.asked came from two different device
      // snapshots (e.g. a first-of-day record taken as the first ask was displayed); its
      // breakdowns are left out so every window.by_* total equals the asked of the days it
      // covers. Those days are listed in window.breakdown_excluded_days.
      // Days with no by_format at all (legacy intake) go in breakdown_missing_days.
      const breakdownDays = [];
      const breakdownExcluded = [];
      const breakdownMissing = [];
      const templateDays = [];
      let templateShown = 0;
      for (const d of rawDays) {
        const asked = Number(d?.today?.asked) || 0;
        if (!d?.by_format) {
          breakdownMissing.push({
            day: d.day,
            asked,
            reason: "no_by_format",
          });
          if (d?.by_curriculum || d?.by_template) breakdownDays.push(d);
          continue;
        }
        const c = countsConsistency(d?.today, d?.by_format);
        if (c && !c.counts_consistent) {
          breakdownExcluded.push({
            day: d.day,
            asked,
            by_format_shown: c.shown_total,
            reason: c.reason || "shown_mismatch",
          });
        } else {
          breakdownDays.push(d);
        }
        if (d?.by_template) {
          templateDays.push(d.day);
          for (const v of Object.values(d.by_template)) templateShown += Number(v?.shown) || 0;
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
      live_readiness.window_days = {
        from: rawDays[0]?.day ?? null,
        to: rawDays[rawDays.length - 1]?.day ?? null,
        days: rawDays.length,
      };
      const live_hints = deriveContentHints(windowMaps);
      const analysis = readAnalysis(uuid);
      const readAnalysisDays = analysis?.window_days;
      const templateCoverage = {
        shown: templateShown,
        asked_in_window: window.asked,
        days_with_template: templateDays,
        ratio: window.asked > 0 ? templateShown / window.asked : 0,
        low: window.asked > 0 && templateShown / window.asked < 0.8,
      };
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
          analysis_window_note:
            "profile.analysis uses the last 7 stored day records; live_readiness uses this request's window. Both use first_try_per_question when counters exist.",
          admin: {
            ai_enabled: Boolean(profile.admin?.ai_enabled || profile.remote_ai),
            human_enabled: Boolean(profile.admin?.human_enabled),
            has_email: Boolean(profile.admin?.email_hash),
            ...readCurationPolicy(profile),
          },
        },
        live_readiness,
        // Derived from window.by_template / by_format: frustrating:* / strong:* (hints only).
        live_hints,
        live_hints_coverage: templateCoverage,
        counts_note: COUNTS_NOTE,
        window: {
          ...window,
          // The window is the last `days` stored day records (active days, not calendar days);
          // profile.analysis uses the last 7 such records, live_readiness uses all of these.
          days: rawDays.length,
          from: rawDays[0]?.day ?? null,
          to: rawDays[rawDays.length - 1]?.day ?? null,
          empty_days: emptyDays,
          breakdown_excluded_days: breakdownExcluded,
          breakdown_missing_days: breakdownMissing,
          breakdown_days_counted: breakdownDays.length,
          by_template_coverage: templateCoverage,
          by_format: shownShape(windowMaps.by_format),
          by_curriculum: shownShape(windowMaps.by_curriculum),
          by_template: shownShape(windowMaps.by_template),
        },
        days,
      });
    }
    case "my_recent_questions": {
      const dayLim = Math.min(14, Math.max(1, Number(a.days) || 14));
      const qLim = Math.min(200, Math.max(1, Number(a.limit) || 200));
      const rawDays = listDayBatchesForUuid(uuid, dayLim);
      const byQ = new Map();
      for (const d of rawDays) {
        const map = d?.by_question;
        if (!map || typeof map !== "object") continue;
        for (const [qid, raw] of Object.entries(map)) {
          if (!qid) continue;
          const cur = byQ.get(qid) || {
            qid,
            days: [],
            shown: 0, correct: 0, wrong: 0, skipped: 0,
            first_try: 0, missed: 0, abandoned: 0,
          };
          cur.shown += Number(raw?.shown) || 0;
          cur.correct += Number(raw?.correct) || 0;
          cur.skipped += Number(raw?.skipped) || 0;
          cur.wrong += Number(raw?.wrong) || 0;
          cur.first_try += Number(raw?.first_try) || 0;
          cur.missed += Number(raw?.missed) || 0;
          cur.abandoned += Number(raw?.abandoned) || 0;
          if (!cur.days.includes(d.day)) cur.days.push(d.day);
          byQ.set(qid, cur);
        }
      }
      const questions = [...byQ.values()]
        .sort((a, b) => (b.missed + b.skipped + b.abandoned) - (a.missed + a.skipped + a.abandoned)
          || b.shown - a.shown)
        .slice(0, qLim)
        .map((row) => {
          const cat = lookupQuestion(row.qid);
          const solved = row.correct;
          const abandoned = row.abandoned > 0
            ? row.abandoned
            : Math.max(0, row.shown - solved - row.skipped);
          return {
            qid: row.qid,
            days: row.days,
            pack: cat?.pack || packFromQid(row.qid),
            level: cat?.level ?? null,
            format: cat?.format || null,
            spoken: cat?.spoken || null,
            display: cat?.display || null,
            choices: cat?.choices || [],
            correct: cat?.correct || null,
            prompt_source: cat?.prompt_source || "unavailable",
            shown: row.shown,
            solved,
            wrong_taps: row.wrong,
            skipped: row.skipped,
            first_try: row.first_try,
            missed: row.missed,
            abandoned,
          };
        });
      return toolResult({
        user_uuid: uuid,
        days: rawDays.map((d) => d.day),
        question_count: questions.length,
        note: "Outcomes are per-qid aggregates from stored day batches (by_question). Prompt text is the published catalog rendering, not a device screenshot. Choice order on the tablet may differ.",
        questions,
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
      const device = familyStore()?.install(uuid);
      if (!rec && device?.retired == null && !device?.secret_hash && bunnyConfigured()) {
        rec = await getDayBatchInbox(uuid, day);
      }
      if (!rec) return toolResult({ error: "not_found", day, user_uuid: uuid }, true);
      // Lean only — full day.json was duplicating payload size for agents.
      // by_question stays off this tool; use my_recent_questions.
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
      if (familyStore()?.install(uuid)?.retired != null) return toolResult({ error: "device_retired" }, true);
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

async function callCommunityTool(name, args) {
  const a = args && typeof args === "object" ? args : {};
  switch (name) {
    case "volunteer_health":
    case "community_health": {
      const jobs = listVolunteerRequests(64);
      return toolResult({
        ok: true,
        eligible_requests: jobs.length,
        token_configured: communityTokenConfigured(),
        assignment: "pull",
      });
    }
    case "volunteer_pending":
    case "community_pending":
      return toolResult({
        requests: listVolunteerRequests(a.limit),
        note: "Choose a request_id to review. Device UUIDs and parent identity are not included.",
      });
    case "volunteer_get": {
      const job = resolveVolunteerRequest(a.request_id);
      if (!job) return toolResult({ ok: false, error: "not_eligible" }, true);
      return toolResult(minimizedVolunteerView(job));
    }
    case "volunteer_claim":
      return toolResult(claimVolunteerRequest(a.request_id));
    case "volunteer_propose":
      return toolResult(submitVolunteerProposal(a.request_id, a));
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
      return [...PARENT_TOOLS, ...OPS_TOOLS, ...COMMUNITY_TOOLS, ...feedbackToolsForRole("ops")];
    case "community":
      return [...COMMUNITY_TOOLS, ...feedbackToolsForRole("public")];
    case "parent":
      return [...PARENT_TOOLS, ...feedbackToolsForRole("parent"), ...(familyStore() ? ASSISTANCE_TOOLS : [])];
    case "transfer_staff":
      return familyStore() ? ASSISTANCE_TOOLS : [];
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

    const assistance = ASSISTANCE_TOOLS.some((tool) => tool.name === name);
    if (assistance && (principal.role === "parent" || principal.role === "transfer_staff")) {
      const result = await assist(name, args.reference, principal, meta.ip);
      return { httpStatus: 200, body: { jsonrpc: "2.0", id, result: toolResult(result, Boolean(result.error)) } };
    }
    if (principal.role === "transfer_staff") {
      return { httpStatus: 200, body: { jsonrpc: "2.0", id, error: { code: -32601, message: "unknown_tool" } } };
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

    if (principal.role === "community") {
      const community = await callCommunityTool(name, args);
      if (community) {
        return { httpStatus: 200, body: { jsonrpc: "2.0", id, result: community } };
      }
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
      const community = await callCommunityTool(name, args);
      if (community) {
        return { httpStatus: 200, body: { jsonrpc: "2.0", id, result: community } };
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
