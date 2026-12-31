/**
 * MCP tool layer for public feedback + triage + dev tasks.
 *
 * Roles (see mcp.mjs resolvePrincipal):
 *   public  - no Authorization header: submit_feedback only (anonymous)
 *   parent  - Parent Admin Bearer: submit_feedback is "verified" (pseudonym only)
 *   triage  - QUIZGATE_FEEDBACK_TRIAGE_TOKEN: list/get/triage feedback, read tasks
 *   dev     - QUIZGATE_FEEDBACK_DEV_TOKEN: read feedback + tasks, claim/update tasks
 *   ops     - existing ops secret: everything triage + dev can do
 */
import { timingSafeEqual } from "node:crypto";
import {
  KINDS,
  TARGET_TYPES,
  VERDICTS,
  TASK_STATUS,
  ITEM_STATUS,
  normalizeSubmission,
  checkRate,
  hashIp,
  recordSubmission,
  setIrcStatus,
  ircLine,
  verdictLine,
  publicItem,
  getItem,
  listItems,
  triageItem,
  getTask,
  listTasks,
  claimTask,
  updateTask,
} from "./feedbackStore.mjs";
import { ircFromEnv } from "./ircFeedback.mjs";

export const CHANNEL_NAME = "#quizgate-feedback";

let irc = null;
function ircClient() {
  if (!irc) irc = ircFromEnv();
  return irc;
}

/** Tests inject a fake (or null to rebuild from env). */
export function setIrcClientForTests(client) {
  irc = client;
}

// ---------------------------------------------------------------- token roles

function tokenMatches(presented, expected) {
  if (!expected || !presented) return false;
  const a = Buffer.from(String(presented));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

function bearerOf(headers) {
  const auth = headers?.authorization || headers?.Authorization || "";
  return String(auth).startsWith("Bearer ") ? String(auth).slice(7).trim() : "";
}

/** @returns {"triage"|"dev"|null} */
export function feedbackRoleFromHeaders(headers) {
  const token = bearerOf(headers);
  if (!token) return null;
  if (tokenMatches(token, process.env.QUIZGATE_FEEDBACK_TRIAGE_TOKEN?.trim())) return "triage";
  if (tokenMatches(token, process.env.QUIZGATE_FEEDBACK_DEV_TOKEN?.trim())) return "dev";
  return null;
}

// ---------------------------------------------------------------- curriculum check

let curriculaCache = { at: 0, ids: null };

/** Known curriculum ids from the public index (cached 1h). null = could not check. */
async function knownCurriculumIds() {
  if (process.env.QUIZGATE_FEEDBACK_VERIFY === "0") return null;
  const now = Date.now();
  if (curriculaCache.ids && now - curriculaCache.at < 3600_000) return curriculaCache.ids;
  const url =
    process.env.QUIZGATE_CURRICULA_INDEX_URL || "https://quizgate.app/curricula/index.json";
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return curriculaCache.ids;
    const j = await res.json();
    const ids = new Set((j.curricula || []).map((c) => String(c.id)));
    if (ids.size) curriculaCache = { at: now, ids };
    return curriculaCache.ids;
  } catch {
    return curriculaCache.ids;
  }
}

export function resetCurriculaCacheForTests() {
  curriculaCache = { at: 0, ids: null };
}

// ---------------------------------------------------------------- tool defs

const TARGET_SCHEMA = {
  type: "object",
  description:
    "What the feedback is about, so another agent can act on it. type=curriculum needs curriculum_id; type=question needs question_id (copy it from https://quizgate.app/curricula/<pack>). Use type=app/site/other for everything else.",
  properties: {
    type: { type: "string", enum: TARGET_TYPES },
    curriculum_id: {
      type: "string",
      description: "Pack id, e.g. first-access, basic-math, first-touch.",
    },
    question_id: { type: "string", description: "Ask id, e.g. fa.k.nf567." },
    curriculum_version: { type: "integer", minimum: 1, description: "Version of the curriculum pack being reviewed." },
    configuration_id: { type: "string", description: "Rendered configuration id from question details." },
    level: { type: "number", description: "Curriculum level the learner was on (0+)." },
    format: {
      type: "string",
      description: "Ask format: choice, equation, true_false, access, ...",
    },
    template: { type: "string", description: "Ask template id when known." },
    screen: {
      type: "string",
      description: "For app/site: screen or page name (e.g. Setup, Hard quiz, /support).",
    },
    app_version: { type: "string", description: "App version, e.g. 1.1.0." },
  },
  additionalProperties: false,
};

const SUBMIT_FEEDBACK = {
  name: "submit_feedback",
  description:
    "PUBLIC, no authentication. Recommend a change to a QuizGate curriculum, one question, or anything else in the app or website. The text is posted as ONE line to the public IRC channel #quizgate-feedback and stored for triage by a curator (spam is filtered there). Always set target so it can be acted on. Never include a child's name or identifying details, a Device UUID, tokens or passwords. Add a Parent Admin Bearer to be marked 'verified' (shown only as an anonymous pseudonym, never your UUID). Rate limited (about 5 per minute); identical repeats are ignored.",
  inputSchema: {
    type: "object",
    properties: {
      message: {
        type: "string",
        description:
          "What should change and why (3-1000 chars). Include what you expected and what you saw; for a content error give the wrong text and the correct answer.",
      },
      kind: { type: "string", enum: KINDS, description: "Default suggestion." },
      target: TARGET_SCHEMA,
      contact: {
        type: "string",
        description:
          "Optional reply address. Stored for the curator only; never posted publicly.",
      },
    },
    required: ["message"],
    additionalProperties: false,
  },
};

const FEEDBACK_LIST = {
  name: "feedback_list",
  description:
    "Triage/dev only. List stored feedback items, newest first. Filter by status (new, accepted, duplicate, spam, needs_info, wontfix), kind, curriculum_id, question_id or created after `since` (ms).",
  inputSchema: {
    type: "object",
    properties: {
      status: { type: "string", enum: ITEM_STATUS },
      kind: { type: "string", enum: KINDS },
      curriculum_id: { type: "string" },
      question_id: { type: "string" },
      since: { type: "number", description: "Only items created after this epoch ms." },
      limit: { type: "number", description: "Default 20, max 100." },
    },
    additionalProperties: false,
  },
};

const FEEDBACK_GET = {
  name: "feedback_get",
  description: "Triage/dev only. One feedback item by id (fb-xxxxxxxx), including its triage verdict and linked task id.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
    additionalProperties: false,
  },
};

const FEEDBACK_TRIAGE = {
  name: "feedback_triage",
  description:
    "Triage only. Record a verdict for one item. verdict=accept with dev_required=true creates ONE dev task (give title, acceptance criteria, suggested_files) for a Cursor/dev agent. duplicate needs merged_into (an existing fb id). spam and needs_info need no task. A short verdict line is posted to #quizgate-feedback; keep summary free of private data.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string" },
      verdict: { type: "string", enum: VERDICTS },
      category: {
        type: "string",
        description: "Short label, e.g. content_error, difficulty, ui, schedule, new_pack.",
      },
      summary: { type: "string", description: "One or two sentences of reasoning." },
      dev_required: { type: "boolean", description: "Only meaningful with verdict=accept." },
      title: { type: "string", description: "Dev task title (dev_required)." },
      acceptance: { type: "string", description: "Acceptance criteria for the dev task." },
      suggested_files: { type: "array", items: { type: "string" } },
      priority: { type: "string", enum: ["low", "normal", "high"] },
      merged_into: { type: "string", description: "Existing fb id (verdict=duplicate)." },
    },
    required: ["id", "verdict"],
    additionalProperties: false,
  },
};

const DEV_TASKS_LIST = {
  name: "dev_tasks_list",
  description:
    "Triage/dev only. List dev tasks (open first by priority). An expired claim reads as open again.",
  inputSchema: {
    type: "object",
    properties: {
      status: { type: "string", enum: TASK_STATUS },
      limit: { type: "number" },
    },
    additionalProperties: false,
  },
};

const DEV_TASK_GET = {
  name: "dev_task_get",
  description: "Triage/dev only. One dev task by id (dt-xxxxxxxx) with its linked feedback.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
    additionalProperties: false,
  },
};

const DEV_TASK_CLAIM = {
  name: "dev_task_claim",
  description:
    "Dev only. Claim an OPEN task for 4 hours. Give a stable agent name. Fails if it is already claimed.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string" },
      agent: { type: "string", description: "Your agent name, e.g. cursor-dev-1." },
    },
    required: ["id", "agent"],
    additionalProperties: false,
  },
};

const DEV_TASK_UPDATE = {
  name: "dev_task_update",
  description:
    "Dev only, by the claiming agent. status: in_progress (extends the lease), needs_review (add ref = commit or MR URL), done, or released (reopens the task). Add a short note; never put tokens or private data in it.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string" },
      agent: { type: "string" },
      status: { type: "string", enum: ["in_progress", "needs_review", "done", "released"] },
      note: { type: "string" },
      ref: { type: "string", description: "Commit sha or merge request URL." },
    },
    required: ["id", "agent", "status"],
    additionalProperties: false,
  },
};

const TRIAGE_TOOLS = [FEEDBACK_LIST, FEEDBACK_GET, FEEDBACK_TRIAGE, DEV_TASKS_LIST, DEV_TASK_GET];
const DEV_TOOLS = [FEEDBACK_GET, DEV_TASKS_LIST, DEV_TASK_GET, DEV_TASK_CLAIM, DEV_TASK_UPDATE];

/** Tools to append for a principal role (submit_feedback is available to every role). */
export function feedbackToolsForRole(role) {
  switch (role) {
    case "ops":
      return [SUBMIT_FEEDBACK, ...TRIAGE_TOOLS, DEV_TASK_CLAIM, DEV_TASK_UPDATE];
    case "triage":
      return [SUBMIT_FEEDBACK, ...TRIAGE_TOOLS];
    case "dev":
      return [SUBMIT_FEEDBACK, ...DEV_TOOLS];
    default:
      return [SUBMIT_FEEDBACK];
  }
}

export function feedbackToolNames() {
  return new Set(
    [SUBMIT_FEEDBACK, ...TRIAGE_TOOLS, ...DEV_TOOLS].map((t) => t.name),
  );
}

// ---------------------------------------------------------------- calls

const ROLE_ALLOWS = {
  public: new Set(["submit_feedback"]),
  parent: new Set(["submit_feedback"]),
  triage: new Set(feedbackToolsForRole("triage").map((t) => t.name)),
  dev: new Set(feedbackToolsForRole("dev").map((t) => t.name)),
  ops: new Set(feedbackToolsForRole("ops").map((t) => t.name)),
};

function postVerdict(item, task) {
  const client = ircClient();
  client.post(verdictLine(item, task), () => {});
}

function leanTask(task) {
  if (!task) return null;
  const { schema, ...rest } = task;
  void schema;
  return rest;
}

/**
 * @param {string} name tool name
 * @param {object} args
 * @param {{ role: string, uuid?: string|null, ip?: string }} ctx
 * @returns {Promise<{ obj: object, isError?: boolean, retryAfterSecs?: number } | null>} null = not a feedback tool
 */
export async function callFeedbackTool(name, args, ctx) {
  if (!feedbackToolNames().has(name)) return null;
  const role = ctx.role || "public";
  if (!ROLE_ALLOWS[role]?.has(name)) {
    return { obj: { error: "forbidden", tool: name }, isError: true };
  }
  const a = args && typeof args === "object" ? args : {};

  switch (name) {
    case "submit_feedback": {
      const norm = normalizeSubmission(a);
      if (!norm.ok) return { obj: { ok: false, error: norm.error }, isError: true };
      const rate = checkRate(hashIp(ctx.ip));
      if (!rate.ok) {
        return {
          obj: { ok: false, error: "rate_limited", reason: rate.reason, retry_after_secs: rate.retryAfterSecs },
          isError: true,
          retryAfterSecs: rate.retryAfterSecs,
        };
      }
      let curriculumKnown = null;
      const cid = norm.value.target.curriculum_id;
      if (cid) {
        const ids = await knownCurriculumIds();
        curriculumKnown = ids ? ids.has(cid) : null;
      }
      const { item, duplicate } = recordSubmission(norm.value, {
        ip: ctx.ip,
        uuid: role === "parent" ? ctx.uuid : null,
        curriculumKnown,
      });
      if (duplicate) {
        return {
          obj: {
            ok: true,
            id: item.id,
            duplicate: true,
            note: "An identical item was already received; nothing new was posted.",
          },
        };
      }
      const client = ircClient();
      if (!client.enabled) {
        setIrcStatus(item.id, "disabled");
      } else {
        client.post(ircLine(item), (res) => {
          setIrcStatus(item.id, res.ok ? "sent" : "failed", res.error || "");
        });
      }
      return {
        obj: {
          ok: true,
          id: item.id,
          status: item.status,
          identity: item.identity,
          target_verified: item.target_verified,
          channel: CHANNEL_NAME,
          note: "Received for curator review. The message may appear in the public channel.",
        },
      };
    }
    case "feedback_list": {
      const items = listItems(a).map((it) => publicItem(it));
      return { obj: { count: items.length, items } };
    }
    case "feedback_get": {
      const item = getItem(a.id);
      if (!item) return { obj: { error: "not_found" }, isError: true };
      // Reply-to contact is for the curator only; the dev agent never sees it.
      return {
        obj: {
          item: publicItem(item, { includeContact: role !== "dev" }),
          task: leanTask(item.task_id ? getTask(item.task_id) : null),
        },
      };
    }
    case "feedback_triage": {
      const out = triageItem(a, role === "ops" ? "ops" : "triage");
      if (!out.ok) return { obj: { ok: false, error: out.error }, isError: true };
      postVerdict(out.item, out.task);
      return {
        obj: {
          ok: true,
          item: publicItem(out.item),
          task: leanTask(out.task),
        },
      };
    }
    case "dev_tasks_list": {
      const tasks = listTasks(a).map(leanTask);
      return { obj: { count: tasks.length, tasks } };
    }
    case "dev_task_get": {
      const task = getTask(a.id);
      if (!task) return { obj: { error: "not_found" }, isError: true };
      const feedback = (task.feedback_ids || [])
        .map((id) => getItem(id))
        .filter(Boolean)
        .map((it) => publicItem(it, { includeContact: false }));
      return { obj: { task: leanTask(task), feedback } };
    }
    case "dev_task_claim": {
      const out = claimTask(a.id, a.agent);
      if (!out.ok) return { obj: { ok: false, error: out.error, task: leanTask(out.task) }, isError: true };
      return { obj: { ok: true, task: leanTask(out.task) } };
    }
    case "dev_task_update": {
      const out = updateTask(a);
      if (!out.ok) return { obj: { ok: false, error: out.error }, isError: true };
      return { obj: { ok: true, task: leanTask(out.task) } };
    }
    default:
      return null;
  }
}
