/**
 * Public feedback ledger + dev-task queue for the QuizGate MCP.
 *
 * Submissions are anonymous by default. A parent session only adds a pseudonym
 * ("u-" + 8 hex of an HMAC), never the Device UUID (the UUID is a read capability).
 * Everything is stored as one JSON file per item/task plus an append-only index.jsonl,
 * the same shape as queue.mjs. The ledger is written BEFORE any IRC post, so an IRC
 * outage never loses a submission.
 */
import { createHmac, createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { emailPepper } from "./emailHash.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const KINDS = ["suggestion", "content_error", "bug", "praise", "question"];
export const TARGET_TYPES = ["curriculum", "question", "template", "app", "site", "other"];
export const VERDICTS = ["accept", "duplicate", "spam", "needs_info", "wontfix"];
export const ITEM_STATUS = ["new", "accepted", "duplicate", "spam", "needs_info", "wontfix"];
export const TASK_STATUS = ["open", "claimed", "in_progress", "needs_review", "done", "released"];

export const MESSAGE_MAX_CHARS = 1000;
export const IRC_LINE_MAX_BYTES = 400;
export const LEASE_MS = 4 * 60 * 60 * 1000;
export const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const RATE = {
  perMinute: 5,
  perDay: 30,
  globalPerDay: 500,
};

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

function root() {
  return process.env.QUIZGATE_FEEDBACK_DIR || join(__dirname, "../.data/feedback");
}

function bin(name) {
  const d = join(root(), name);
  mkdirSync(d, { recursive: true });
  return d;
}

function atomicWrite(fp, obj) {
  const tmp = `${fp}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2));
  renameSync(tmp, fp);
}

function appendIndex(event, id, extra = {}) {
  mkdirSync(root(), { recursive: true });
  appendFileSync(
    join(root(), "index.jsonl"),
    JSON.stringify({ at_ms: Date.now(), event, id, ...extra }) + "\n",
  );
}

// ---------------------------------------------------------------- sanitizing

/** Single-line, control-char-free text capped at `max` characters. */
export function cleanLine(value, max) {
  return String(value ?? "")
    .replace(CONTROL_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Multi-line allowed in the ledger (still control-free), capped at `max` characters. */
export function cleanBody(value, max) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** Byte-truncate without splitting a UTF-8 sequence. */
export function truncateUtf8(text, maxBytes) {
  const buf = Buffer.from(String(text), "utf8");
  if (buf.length <= maxBytes) return String(text);
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString("utf8");
}

function cleanId(value) {
  const s = cleanLine(value, 80);
  return s && ID_RE.test(s) ? s : "";
}

function cleanSmallInt(value, lo, hi) {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : undefined;
}

// ---------------------------------------------------------------- identity

function feedbackPepper() {
  return process.env.QUIZGATE_FEEDBACK_PEPPER || emailPepper();
}

/** Public pseudonym for a parent session. One-way; the UUID itself is never published. */
export function pseudonymForUuid(uuid) {
  const mac = createHmac("sha256", feedbackPepper())
    .update(`fb-user:${String(uuid).toLowerCase()}`)
    .digest("hex");
  return `u-${mac.slice(0, 8)}`;
}

export function hashIp(ip) {
  return createHmac("sha256", feedbackPepper())
    .update(`fb-ip:${String(ip || "unknown")}`)
    .digest("hex")
    .slice(0, 16);
}

function messageHash(item) {
  const t = item.target || {};
  const fields = [item.kind, t.type, t.curriculum_id || "", t.question_id || "", item.message.toLowerCase()];
  if (t.curriculum_version || t.configuration_id) {
    fields.push(t.curriculum_version || "", t.configuration_id || "");
  }
  return createHash("sha256")
    .update(fields.join("\u0001"))
    .digest("hex")
    .slice(0, 24);
}

// ---------------------------------------------------------------- rate limit

const rateState = { byIp: new Map(), day: "", globalCount: 0 };

export function resetRateLimits() {
  rateState.byIp.clear();
  rateState.day = "";
  rateState.globalCount = 0;
}

/**
 * @returns {{ ok: true } | { ok: false, retryAfterSecs: number, reason: string }}
 */
export function checkRate(ipHash, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (rateState.day !== day) {
    rateState.day = day;
    rateState.globalCount = 0;
    rateState.byIp.clear();
  }
  if (rateState.globalCount >= RATE.globalPerDay) {
    return { ok: false, reason: "global_daily_cap", retryAfterSecs: 3600 };
  }
  const hits = (rateState.byIp.get(ipHash) || []).filter((t) => now - t < 24 * 3600_000);
  const lastMinute = hits.filter((t) => now - t < 60_000);
  if (lastMinute.length >= RATE.perMinute) {
    const oldest = Math.min(...lastMinute);
    return {
      ok: false,
      reason: "rate_per_minute",
      retryAfterSecs: Math.max(1, Math.ceil((60_000 - (now - oldest)) / 1000)),
    };
  }
  if (hits.length >= RATE.perDay) {
    const oldest = Math.min(...hits);
    return {
      ok: false,
      reason: "rate_per_day",
      retryAfterSecs: Math.max(60, Math.ceil((24 * 3600_000 - (now - oldest)) / 1000)),
    };
  }
  hits.push(now);
  rateState.byIp.set(ipHash, hits);
  rateState.globalCount++;
  return { ok: true };
}

// ---------------------------------------------------------------- submission

/**
 * Validate and normalise caller input. Never throws.
 * @returns {{ ok: true, value: object } | { ok: false, error: string }}
 */
export function normalizeSubmission(args) {
  const a = args && typeof args === "object" ? args : {};
  // Honeypot for the web form: bots fill hidden fields, humans and agents do not.
  if (a.website || a.url_confirm || a.hp) return { ok: false, error: "rejected" };

  const message = cleanBody(a.message, MESSAGE_MAX_CHARS);
  if (message.length < 3) return { ok: false, error: "message_required" };

  const kind = KINDS.includes(a.kind) ? a.kind : "suggestion";
  const t = a.target && typeof a.target === "object" ? a.target : {};
  let type = TARGET_TYPES.includes(t.type) ? t.type : "";
  const curriculum_id = cleanId(t.curriculum_id);
  const question_id = cleanId(t.question_id);
  if (!type) type = question_id ? "question" : curriculum_id ? "curriculum" : "other";
  if (t.type && !TARGET_TYPES.includes(t.type)) return { ok: false, error: "invalid_target_type" };

  const target = { type };
  if (curriculum_id) target.curriculum_id = curriculum_id;
  if (question_id) target.question_id = question_id;
  const curriculumVersion = cleanSmallInt(t.curriculum_version, 1, Number.MAX_SAFE_INTEGER);
  if (curriculum_id && curriculumVersion !== undefined) target.curriculum_version = curriculumVersion;
  const configurationId = cleanId(t.configuration_id);
  if (curriculum_id && question_id && configurationId) target.configuration_id = configurationId;
  const level = cleanSmallInt(t.level, 0, 20);
  if (level !== undefined) target.level = level;
  const format = cleanId(t.format);
  if (format) target.format = format;
  const template = cleanId(t.template);
  if (template) target.template = template;
  const screen = cleanLine(t.screen, 40);
  if (screen) target.screen = screen;
  const app_version = cleanLine(t.app_version, 32);
  if (app_version && VERSION_RE.test(app_version)) target.app_version = app_version;

  if (type === "question" && !question_id) return { ok: false, error: "question_id_required" };
  if (type === "curriculum" && !curriculum_id) return { ok: false, error: "curriculum_id_required" };

  const source = ["mcp", "web", "app"].includes(a.source) ? a.source : "mcp";
  const contact = cleanLine(a.contact, 120);
  return { ok: true, value: { kind, target, message, source, contact } };
}

/** Compact target label used in IRC lines and logs. */
export function targetLabel(target) {
  const t = target || {};
  const parts = [];
  if (t.type === "app") {
    parts.push("app");
    if (t.screen) parts.push(`screen:${t.screen}`.replace(/\s/g, "_"));
    if (t.app_version) parts.push(`v${t.app_version}`);
  } else if (t.type === "site") {
    parts.push("site");
    if (t.screen) parts.push(`page:${t.screen}`.replace(/\s/g, "_"));
  } else {
    parts.push(t.curriculum_id ? `curriculum:${t.curriculum_id}` : t.type || "other");
    if (t.curriculum_version) parts.push(`v${t.curriculum_version}`);
    if (t.question_id) parts.push(`q:${t.question_id}`);
    if (t.level !== undefined) parts.push(`L${t.level}`);
    if (t.format) parts.push(`fmt:${t.format}`);
    if (t.template) parts.push(`tpl:${t.template}`);
  }
  return parts.join("/");
}

/** One IRC PRIVMSG body (no CR/LF, at most IRC_LINE_MAX_BYTES). Never contains contact or UUID. */
export function ircLine(item) {
  const who = item.identity === "verified" ? `verified:${item.pseudonym}` : "anon";
  const head = `[${item.id}] ${who} ${item.kind} ${targetLabel(item.target)} :: `;
  const body = cleanLine(item.message, MESSAGE_MAX_CHARS);
  const budget = IRC_LINE_MAX_BYTES - Buffer.byteLength(head, "utf8");
  let text = body;
  if (Buffer.byteLength(text, "utf8") > budget) {
    text = truncateUtf8(text, Math.max(0, budget - 3)).trimEnd() + "...";
  }
  return head + text;
}

function newId(prefix) {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

function readJson(fp) {
  try {
    return JSON.parse(readFileSync(fp, "utf8"));
  } catch {
    return null;
  }
}

export function getItem(id) {
  if (!/^fb-[a-f0-9]{8}$/.test(String(id || ""))) return null;
  const fp = join(bin("items"), `${id}.json`);
  return existsSync(fp) ? readJson(fp) : null;
}

function saveItem(item) {
  item.updated_at_ms = Date.now();
  atomicWrite(join(bin("items"), `${item.id}.json`), item);
  return item;
}

/** Find a recent identical submission (same kind/target/message). */
function findDuplicate(hash, now) {
  const dir = bin("items");
  const names = readdirSync(dir).filter((n) => n.endsWith(".json")).sort().reverse();
  for (const name of names.slice(0, 400)) {
    const it = readJson(join(dir, name));
    if (it && it.msg_hash === hash && now - it.created_at_ms < DEDUPE_WINDOW_MS) return it;
  }
  return null;
}

/**
 * Store a validated submission.
 * @param {object} value normalizeSubmission().value
 * @param {{ ip?: string, uuid?: string|null, curriculumKnown?: boolean|null, now?: number }} ctx
 * @returns {{ item: object, duplicate: boolean }}
 */
export function recordSubmission(value, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const verified = Boolean(ctx.uuid);
  const draft = {
    kind: value.kind,
    target: value.target,
    message: value.message,
  };
  const msg_hash = messageHash(draft);
  const dup = findDuplicate(msg_hash, now);
  if (dup) return { item: dup, duplicate: true };

  const item = {
    id: newId("fb"),
    schema: "quizgate.feedback.v1",
    created_at_ms: now,
    updated_at_ms: now,
    status: "new",
    kind: value.kind,
    target: value.target,
    target_verified: ctx.curriculumKnown ?? null,
    message: value.message,
    contact: value.contact || "",
    source: value.source,
    identity: verified ? "verified" : "anon",
    pseudonym: verified ? pseudonymForUuid(ctx.uuid) : null,
    ip_hash: hashIp(ctx.ip),
    msg_hash,
    irc: { status: "pending", at_ms: now },
    triage: null,
    task_id: null,
  };
  atomicWrite(join(bin("items"), `${item.id}.json`), item);
  appendIndex("submitted", item.id, { kind: item.kind, identity: item.identity });
  return { item, duplicate: false };
}

export function setIrcStatus(id, status, detail = "") {
  const item = getItem(id);
  if (!item) return null;
  item.irc = { status, at_ms: Date.now(), ...(detail ? { detail: cleanLine(detail, 120) } : {}) };
  return saveItem(item);
}

/** Public view of an item (no ip_hash / msg_hash). */
export function publicItem(item, { includeContact = true } = {}) {
  if (!item) return null;
  const { ip_hash, msg_hash, contact, ...rest } = item;
  void ip_hash;
  void msg_hash;
  return includeContact ? { ...rest, contact } : rest;
}

export function listItems({ status, since, curriculum_id, question_id, kind, limit = 20 } = {}) {
  const dir = bin("items");
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const sinceMs = Number(since) || 0;
  const out = [];
  const names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  const items = [];
  for (const name of names) {
    const it = readJson(join(dir, name));
    if (it) items.push(it);
  }
  items.sort((a, b) => b.created_at_ms - a.created_at_ms);
  for (const it of items) {
    if (status && it.status !== status) continue;
    if (kind && it.kind !== kind) continue;
    if (sinceMs && it.created_at_ms <= sinceMs) continue;
    if (curriculum_id && it.target?.curriculum_id !== curriculum_id) continue;
    if (question_id && it.target?.question_id !== question_id) continue;
    out.push(it);
    if (out.length >= lim) break;
  }
  return out;
}

// ---------------------------------------------------------------- triage

/**
 * Record a triage verdict. `accept` + `dev_required` creates one dev task (once).
 * @returns {{ ok: true, item: object, task: object|null } | { ok: false, error: string }}
 */
export function triageItem(args, by = "triage") {
  const a = args && typeof args === "object" ? args : {};
  const item = getItem(a.id);
  if (!item) return { ok: false, error: "not_found" };
  if (!VERDICTS.includes(a.verdict)) return { ok: false, error: "invalid_verdict" };

  const summary = cleanBody(a.summary, 600);
  const category = cleanLine(a.category, 40);
  const devRequired = a.verdict === "accept" && Boolean(a.dev_required);
  let mergedInto = "";
  if (a.verdict === "duplicate") {
    mergedInto = cleanLine(a.merged_into, 20);
    if (!getItem(mergedInto) || mergedInto === item.id) {
      return { ok: false, error: "merged_into_required" };
    }
  }
  const status = a.verdict === "accept" ? "accepted" : a.verdict;
  item.status = status;
  item.triage = {
    verdict: a.verdict,
    category,
    summary,
    dev_required: devRequired,
    merged_into: mergedInto || null,
    by: cleanLine(by, 40),
    at_ms: Date.now(),
  };

  let task = null;
  if (devRequired) {
    task = item.task_id ? getTask(item.task_id) : null;
    if (!task) {
      task = createTask({
        feedback_ids: [item.id],
        title: cleanLine(a.title || summary || item.message, 120) || `Feedback ${item.id}`,
        target: item.target,
        summary,
        acceptance: cleanBody(a.acceptance, 800),
        suggested_files: Array.isArray(a.suggested_files)
          ? a.suggested_files.map((f) => cleanLine(f, 160)).filter(Boolean).slice(0, 12)
          : [],
        priority: ["low", "normal", "high"].includes(a.priority) ? a.priority : "normal",
      });
      item.task_id = task.id;
    }
  }
  saveItem(item);
  appendIndex("triaged", item.id, { verdict: a.verdict, task_id: item.task_id });
  return { ok: true, item, task };
}

/** Short verdict line for the public channel. */
export function verdictLine(item, task) {
  const t = item.triage || {};
  const bits = [`[${item.id}] triaged: ${t.verdict}`];
  if (t.category) bits.push(t.category);
  if (task) bits.push(`task ${task.id}`);
  if (t.merged_into) bits.push(`dup of ${t.merged_into}`);
  let line = bits.join(" | ");
  if (t.summary && t.verdict !== "spam") {
    line += ` :: ${cleanLine(t.summary, 200)}`;
  }
  return truncateUtf8(line, IRC_LINE_MAX_BYTES);
}

// ---------------------------------------------------------------- dev tasks

function createTask(fields) {
  const now = Date.now();
  const task = {
    id: newId("dt"),
    schema: "quizgate.dev_task.v1",
    created_at_ms: now,
    updated_at_ms: now,
    status: "open",
    claimed_by: null,
    lease_until_ms: null,
    notes: [],
    refs: [],
    ...fields,
  };
  atomicWrite(join(bin("tasks"), `${task.id}.json`), task);
  appendIndex("task_created", task.id, { feedback_ids: task.feedback_ids });
  return task;
}

function saveTask(task) {
  task.updated_at_ms = Date.now();
  atomicWrite(join(bin("tasks"), `${task.id}.json`), task);
  return task;
}

/** Task with an expired lease reads as `open` again (and is requeued on the next write). */
function withEffectiveStatus(task, now = Date.now()) {
  if (!task) return null;
  const leased = task.status === "claimed" || task.status === "in_progress";
  if (leased && task.lease_until_ms && task.lease_until_ms <= now) {
    return { ...task, status: "open", claimed_by: null, lease_until_ms: null, lease_expired: true };
  }
  return task;
}

export function getTask(id) {
  if (!/^dt-[a-f0-9]{8}$/.test(String(id || ""))) return null;
  const fp = join(bin("tasks"), `${id}.json`);
  return existsSync(fp) ? withEffectiveStatus(readJson(fp)) : null;
}

export function listTasks({ status, limit = 20 } = {}) {
  const dir = bin("tasks");
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const tasks = [];
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const t = withEffectiveStatus(readJson(join(dir, name)));
    if (t) tasks.push(t);
  }
  const rank = { high: 0, normal: 1, low: 2 };
  tasks.sort(
    (a, b) =>
      (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) || a.created_at_ms - b.created_at_ms,
  );
  return tasks.filter((t) => !status || t.status === status).slice(0, lim);
}

function agentName(value) {
  return cleanLine(value, 40).replace(/[^A-Za-z0-9._-]/g, "") || "";
}

/** @returns {{ ok: true, task: object } | { ok: false, error: string, task?: object }} */
export function claimTask(id, agent, now = Date.now()) {
  const who = agentName(agent);
  if (!who) return { ok: false, error: "agent_required" };
  const task = getTask(id);
  if (!task) return { ok: false, error: "not_found" };
  if (task.status !== "open") return { ok: false, error: "not_open", task };
  const fp = join(bin("tasks"), `${task.id}.json`);
  const raw = readJson(fp);
  raw.status = "claimed";
  raw.claimed_by = who;
  raw.lease_until_ms = now + LEASE_MS;
  raw.notes = [...(raw.notes || []), { at_ms: now, by: who, text: "claimed" }];
  saveTask(raw);
  appendIndex("task_claimed", raw.id, { by: who });
  return { ok: true, task: raw };
}

/**
 * Move a claimed task forward. Only the claimer may update; `released` reopens it.
 * @returns {{ ok: true, task: object } | { ok: false, error: string }}
 */
export function updateTask(args, now = Date.now()) {
  const a = args && typeof args === "object" ? args : {};
  const who = agentName(a.agent);
  if (!who) return { ok: false, error: "agent_required" };
  if (!["in_progress", "needs_review", "done", "released"].includes(a.status)) {
    return { ok: false, error: "invalid_status" };
  }
  const eff = getTask(a.id);
  if (!eff) return { ok: false, error: "not_found" };
  const raw = readJson(join(bin("tasks"), `${eff.id}.json`));
  if (raw.claimed_by !== who) return { ok: false, error: "not_claimed_by_you" };
  if (eff.lease_expired) return { ok: false, error: "lease_expired" };

  raw.status = a.status === "released" ? "open" : a.status;
  if (a.status === "released") {
    raw.claimed_by = null;
    raw.lease_until_ms = null;
  } else if (a.status === "in_progress") {
    raw.lease_until_ms = now + LEASE_MS;
  }
  const note = cleanBody(a.note, 800);
  if (note) raw.notes = [...(raw.notes || []), { at_ms: now, by: who, text: note }].slice(-30);
  const ref = cleanLine(a.ref, 200);
  if (ref) raw.refs = [...new Set([...(raw.refs || []), ref])].slice(-10);
  saveTask(raw);
  appendIndex("task_updated", raw.id, { status: raw.status, by: who });
  return { ok: true, task: raw };
}