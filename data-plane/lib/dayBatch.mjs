import { familyStore } from "./familyStore.mjs";
/**
 * Day-batch aggregates for SI — Bunny inbox is SoT (MyProblem gather pattern).
 * Local path under {QUIZGATE_BATCH_DIR|CACHE/batches}/{day}/{uuid}.json is an
 * optional mirror for public-stats aggregation / offline tests — never the tip.
 */
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  renameSync,
  readdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isUuid, readUserDays, readUserDay } from "./userStore.mjs";
import {
  bunnyConfigured,
  putDayBatchInbox,
  getDayBatchInbox,
} from "./bunnyInbox.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CACHE = join(__dirname, "../.data/cache");

export const DAY_BATCH_SCHEMA = "quizgate.day_batch.v1";

export function batchesRoot() {
  if (process.env.QUIZGATE_BATCH_DIR) return process.env.QUIZGATE_BATCH_DIR;
  const cache = process.env.QUIZGATE_CACHE_DIR || DEFAULT_CACHE;
  return join(cache, "batches");
}

/** UTC calendar day YYYY-MM-DD */
export function utcDayKey(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

export function dayBatchPath(uuid, day = utcDayKey()) {
  return join(batchesRoot(), assertDayKey(day), `${uuid}.json`);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Reject path traversal / non-calendar day keys. */
export function assertDayKey(day) {
  const ts = typeof day === "string" && DAY_RE.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (!Number.isFinite(ts) || utcDayKey(ts) !== day) {
    throw new Error("invalid_day");
  }
  return day;
}

function nonNegInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.floor(n), 1_000_000);
}

function nonNegLong(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER);
}

const SPLIT_KEYS = ["asked", "right", "wrong", "skipped"].flatMap((k) => [
  `${k}_lock`,
  `${k}_play`,
]);

/** Per-question counters: asks solved / wrong taps / solved on first tap / asks needing a retry. */
const QUESTION_KEYS = ["solved", "wrong_taps", "first_try", "missed", "abandoned", "still_open"];

export function normalizeToday(today) {
  if (!today || typeof today !== "object") {
    return { asked: 0, right: 0, wrong: 0, skipped: 0 };
  }
  const out = {
    asked: nonNegInt(today.asked),
    right: nonNegInt(today.right),
    wrong: nonNegInt(today.wrong),
    skipped: nonNegInt(today.skipped),
  };
  // Lock vs practice splits and the per-question counters (solved / wrong_taps /
  // first_try / missed) are only stored when the client sends them (additive).
  for (const k of SPLIT_KEYS) {
    if (today[k] != null) out[k] = nonNegInt(today[k]);
  }
  for (const k of QUESTION_KEYS) {
    if (today[k] != null) out[k] = nonNegInt(today[k]);
  }
  return out;
}

function normalizeCurriculumId(id, fallback = null) {
  if (id == null) return fallback;
  const s = String(id).trim().slice(0, 128);
  if (!s || /[\\/\0]/.test(s)) return fallback;
  return s;
}

/**
 * Upsert one privacy-safe aggregate per user per day (last-write-wins counts).
 * `day` defaults to the UTC receive day; clients may pass their local day for backfill.
 * Does not store recent_quiz / event trails.
 */
/** Cap per-day question map size (qid → counts). */
const MAX_BY_QUESTION = 80;
const MAX_BY_FORMAT = 8;

const FIRE_STATUS = new Set([
  "ok",
  "a11y_off",
  "never_armed",
  "no_fire_while_interactive",
  "idle_or_off",
  "unknown",
]);

function normalizeCountBlock(v) {
  if (!v || typeof v !== "object") return null;
  const out = {
    shown: nonNegInt(v.shown),
    correct: nonNegInt(v.correct),
    wrong: nonNegInt(v.wrong),
    skipped: nonNegInt(v.skipped),
  };
  // Additive per-question counters (omitted by older clients).
  if (v.first_try != null) out.first_try = nonNegInt(v.first_try);
  if (v.missed != null) out.missed = nonNegInt(v.missed);
  if (v.abandoned != null) out.abandoned = nonNegInt(v.abandoned);
  return out;
}

export function normalizeByQuestion(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  let n = 0;
  for (const [qid, v] of Object.entries(raw)) {
    if (n >= MAX_BY_QUESTION) break;
    const id = String(qid || "")
      .trim()
      .slice(0, 64);
    if (!id || /[\\/\0"]/.test(id)) continue;
    const block = normalizeCountBlock(v);
    if (!block) continue;
    out[id] = block;
    n++;
  }
  return n > 0 ? out : null;
}

const MAX_BY_CURRICULUM = 16;

/** Day-level pack map: curriculum id → shown/correct/wrong/skipped. */
export function normalizeByCurriculum(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  let n = 0;
  for (const [pack, v] of Object.entries(raw)) {
    if (n >= MAX_BY_CURRICULUM) break;
    const id = String(pack || "")
      .trim()
      .slice(0, 64);
    if (!id || /[\\/\0"]/.test(id)) continue;
    const block = normalizeCountBlock(v);
    if (!block) continue;
    out[id] = block;
    n++;
  }
  return n > 0 ? out : null;
}

const MAX_BY_TEMPLATE = 12;
const TEMPLATE_RE = /^[a-z0-9_]{1,32}$/;

/** Day-level ask-template map: fixed-vocab token (next_in_sequence, odd_one_out, ...) → counts. */
export function normalizeByTemplate(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  let n = 0;
  for (const [tpl, v] of Object.entries(raw)) {
    if (n >= MAX_BY_TEMPLATE) break;
    const id = String(tpl || "").trim().toLowerCase();
    if (!TEMPLATE_RE.test(id)) continue;
    const block = normalizeCountBlock(v);
    if (!block) continue;
    out[id] = block;
    n++;
  }
  return n > 0 ? out : null;
}

/** Day-level ask-format map: equation|true_false|choice|unknown → counts. */
export function normalizeByFormat(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  let n = 0;
  for (const [fmt, v] of Object.entries(raw)) {
    if (n >= MAX_BY_FORMAT) break;
    const id = String(fmt || "")
      .trim()
      .slice(0, 32);
    if (!id || /[\\/\0"]/.test(id)) continue;
    const block = normalizeCountBlock(v);
    if (!block) continue;
    out[id] = block;
    n++;
  }
  return n > 0 ? out : null;
}

export function normalizeSchedule(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  let status = String(raw.fire_status || raw.fireStatus || "unknown")
    .trim()
    .slice(0, 48);
  if (!FIRE_STATUS.has(status)) status = "unknown";
  return {
    a11y: nonNegInt(raw.a11y) > 0 ? 1 : 0,
    armed: nonNegInt(raw.armed) > 0 ? 1 : 0,
    alarm_fired: nonNegInt(raw.alarm_fired ?? raw.alarmFired),
    alarm_scheduled: nonNegInt(raw.alarm_scheduled ?? raw.alarmScheduled),
    arm_blocked: nonNegInt(raw.arm_blocked ?? raw.armBlocked),
    skip_fire: nonNegInt(raw.skip_fire ?? raw.skipFire),
    boot_skip: nonNegInt(raw.boot_skip ?? raw.bootSkip),
    quiz_started: nonNegInt(raw.quiz_started ?? raw.quizStarted),
    interactive_ms: nonNegLong(raw.interactive_ms ?? raw.interactiveMs),
    fire_status: status,
  };
}

/** Privacy-safe latency bands (correct/wrong only). No raw ms. */
export function normalizeLatency(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const fast = nonNegInt(raw.fast_lt_3s ?? raw.fastLt3s);
  const mid = nonNegInt(raw.mid_3_10s ?? raw.mid3To10s);
  const slow = nonNegInt(raw.slow_ge_10s ?? raw.slowGe10s);
  let n = nonNegInt(raw.n);
  if (n === 0) n = fast + mid + slow;
  if (n === 0 && fast === 0 && mid === 0 && slow === 0) return null;
  return {
    fast_lt_3s: fast,
    mid_3_10s: mid,
    slow_ge_10s: slow,
    n,
  };
}

/** Omit / null from Intake → keep previous; explicit object replaces. */
function keepOrReplace(nextRaw, prevVal, normalize) {
  if (nextRaw == null) return prevVal ?? null;
  return normalize(nextRaw);
}

/** Coarse device label only (e.g. "Samsung SM-X210") — no serials / IMEI. */
export function normalizeDevice(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  let model = String(raw.model || "")
    .trim()
    .slice(0, 64)
    .replace(/[\\/\0]/g, "");
  if (!model) return null;
  // Stable casing: "samsung SM-X210" → "Samsung SM-X210"
  model = model.replace(/^([a-z])/, (c) => c.toUpperCase());
  const out = { model };
  let family = String(raw.family || "")
    .trim()
    .slice(0, 32)
    .replace(/[\\/\0]/g, "");
  if (!family && /^Samsung\s+SM-X/i.test(model)) family = "samsung-tab";
  if (family) out.family = family;
  return out;
}

function sumShown(map) {
  if (!map || typeof map !== "object") return null;
  let n = 0;
  for (const v of Object.values(map)) n += Number(v?.shown) || 0;
  return n;
}

/**
 * Does the by_format split add up to today.asked? Both come from the device; a mismatch
 * means they were built from different sources or snapshots (older clients). Returns null
 * when there is no by_format to compare.
 */
export function countsConsistency(today, byFormat) {
  const asked = Number(today?.asked) || 0;
  const skipped = Number(today?.skipped) || 0;
  const shown = sumShown(byFormat);
  if (shown == null) {
    if (skipped > asked) {
      return { counts_consistent: false, shown_total: null, reason: "skips_exceed_asked" };
    }
    return null;
  }
  const shownOk = shown === asked;
  const skipsOk = skipped <= asked;
  const out = {
    counts_consistent: shownOk && skipsOk,
    shown_total: shown,
  };
  if (!skipsOk) out.reason = "skips_exceed_asked";
  else if (!shownOk) out.reason = "shown_mismatch";
  return out;
}

/**
 * One shown ask has one terminal outcome. Historical days without {@code abandoned}
 * derive it as asked − solved − skipped (never negative). Skip wins over a prior miss,
 * so first_try + missed should be ≤ asked − skipped.
 */
export function deriveOutcomes(today) {
  const t = today || {};
  const asked = Number(t.asked) || 0;
  const solved = t.solved != null ? Number(t.solved) || 0 : Number(t.right) || 0;
  const skipped = Number(t.skipped) || 0;
  const stillOpen = t.still_open != null ? Number(t.still_open) || 0 : 0;
  const abandoned =
    t.abandoned != null
      ? Number(t.abandoned) || 0
      : Math.max(0, asked - solved - skipped - stillOpen);
  const firstTry = Number(t.first_try) || 0;
  const missed = Number(t.missed) || 0;
  const outcomeSum = solved + skipped + abandoned + stillOpen;
  return {
    solved,
    wrong_taps: t.wrong_taps != null ? Number(t.wrong_taps) || 0 : Number(t.wrong) || 0,
    abandoned,
    still_open: stillOpen,
    unresolved: Math.max(0, asked - solved - skipped),
    outcome_consistent: outcomeSum === asked && skipped <= asked,
    attempts_consistent: firstTry + missed <= Math.max(0, asked - skipped),
  };
}

/** Build LWW day-batch record from previous + incoming fields (no I/O). */
export function buildDayBatch(
  uuid,
  { today, curriculum_id, day, by_question, by_format, by_curriculum, by_template, schedule, latency, device, app_version } = {},
  prev = null,
) {
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  const dayKey = assertDayKey(day || utcDayKey());
  const now = Date.now();
  const byQ = keepOrReplace(
    by_question,
    normalizeByQuestion(prev?.by_question),
    normalizeByQuestion
  );
  const byFmt = keepOrReplace(
    by_format,
    normalizeByFormat(prev?.by_format),
    normalizeByFormat
  );
  const byCur = keepOrReplace(
    by_curriculum,
    normalizeByCurriculum(prev?.by_curriculum),
    normalizeByCurriculum
  );
  const byTpl = keepOrReplace(
    by_template,
    normalizeByTemplate(prev?.by_template),
    normalizeByTemplate
  );
  const sched = keepOrReplace(
    schedule,
    normalizeSchedule(prev?.schedule),
    normalizeSchedule
  );
  const lat = keepOrReplace(latency, normalizeLatency(prev?.latency), normalizeLatency);
  const dev = keepOrReplace(device, normalizeDevice(prev?.device), normalizeDevice);
  const rec = {
    schema: DAY_BATCH_SCHEMA,
    user_uuid: uuid,
    day: dayKey,
    curriculum_id: normalizeCurriculumId(
      curriculum_id,
      prev?.curriculum_id || null
    ),
    today: normalizeToday(today != null ? today : prev?.today),
    received_at_ms: now,
    sync_count: nonNegInt(prev?.sync_count) + 1,
  };
  if (byQ) rec.by_question = byQ;
  if (byFmt) rec.by_format = byFmt;
  if (byCur) rec.by_curriculum = byCur;
  if (byTpl) rec.by_template = byTpl;
  const consistency = countsConsistency(rec.today, byFmt);
  if (consistency) {
    rec.counts_consistent = consistency.counts_consistent;
    rec.shown_total = consistency.shown_total;
    // today and by_* arrive in one device snapshot; remember when that last happened.
    if (today != null && by_format != null) rec.snapshot_at_ms = now;
    else if (prev?.snapshot_at_ms != null) rec.snapshot_at_ms = prev.snapshot_at_ms;
  }
  if (sched) rec.schedule = sched;
  if (lat) rec.latency = lat;
  if (dev) rec.device = dev;
  const ver = app_version != null ? String(app_version).trim().slice(0, 32) : prev?.app_version;
  if (ver) rec.app_version = ver;
  return rec;
}

function writeLocalMirror(uuid, rec) {
  const fp = dayBatchPath(uuid, rec.day);
  mkdirSync(dirname(fp), { recursive: true });
  const tmp = `${fp}.${process.pid}.${rec.received_at_ms}.tmp`;
  writeFileSync(tmp, JSON.stringify(rec, null, 2) + "\n");
  renameSync(tmp, fp);
  return fp;
}

/**
 * Local-only upsert (tests / offline mirror). Prefer {@link upsertDayBatch}.
 */
export function writeDayBatch(
  uuid,
  { today, curriculum_id, day, by_question, by_format, by_curriculum, by_template, schedule, latency, device } = {}
) {
  const dayKey = assertDayKey(day || utcDayKey());
  const prev = readLegacyDayBatch(uuid, dayKey);
  const rec = buildDayBatch(
    uuid,
    { today, curriculum_id, day: dayKey, by_question, by_format, by_curriculum, by_template, schedule, latency, device },
    prev,
  );
  writeLocalMirror(uuid, rec);
  return rec;
}

/**
 * One day for a UUID: tip file written by the Relay gateway first, then the legacy local
 * mirror (pre-gateway history). Bunny is read-only history and is not consulted here.
 */
export function readDayBatch(uuid, day = utcDayKey()) {
  if (!isUuid(uuid)) return null;
  const store = familyStore();
  const device = store?.install(uuid.toLowerCase());
  if (device?.retired != null || device?.secret_hash) return store.readDay(uuid.toLowerCase(), day);
  const fromTip = readUserDay(uuid, day);
  if (fromTip) return fromTip;
  return readLegacyDayBatch(uuid, day);
}

function readLegacyDayBatch(uuid, day) {
  const fp = dayBatchPath(uuid, day);
  if (!existsSync(fp)) return null;
  try {
    return JSON.parse(readFileSync(fp, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Day-batches for a UUID, oldest first. Tip days (gateway-written) win over the legacy local
 * mirror for the same day. Used by admin stats and the parent MCP.
 */
export function listDayBatchesForUuid(uuid, limit = 90) {
  if (!isUuid(uuid)) return [];
  const store = familyStore();
  const device = store?.install(uuid.toLowerCase());
  if (device?.retired != null || device?.secret_hash) {
    const days = store.history(uuid.toLowerCase());
    return limit > 0 ? days.slice(-limit) : days;
  }
  return listLegacyAndTipDays(uuid, limit);
}

export function listLegacyAndTipDays(uuid, limit = 0, options = {}) {
  if (!isUuid(uuid)) return [];
  const byDay = new Map();
  for (const rec of listLegacyDayBatches(uuid, 0)) byDay.set(rec.day, rec);
  for (const rec of readUserDays(uuid, 0, options)) byDay.set(rec.day, rec);
  const out = [...byDay.values()].sort((a, b) => String(a.day).localeCompare(String(b.day)));
  if (limit > 0 && out.length > limit) return out.slice(-limit);
  return out;
}

function listLegacyDayBatches(uuid, limit = 90) {
  const root = batchesRoot();
  if (!existsSync(root)) return [];
  let days;
  try {
    days = readdirSync(root)
      .filter((d) => DAY_RE.test(d))
      .sort();
  } catch {
    return [];
  }
  const out = [];
  for (const day of days) {
    const rec = readLegacyDayBatch(uuid, day);
    if (rec) out.push(rec);
  }
  if (limit > 0 && out.length > limit) return out.slice(-limit);
  return out;
}

/**
 * @deprecated Legacy Intake/Bunny write path (kept for QUIZGATE_LEGACY_SYNC=1 and tests).
 * Tablets now upload through the Relay gateway (`batch_stats`); see docs/DATA_PLANE.md.
 * Upsert day-batch: Bunny inbox is SoT when configured; local cache is a mirror.
 * Dev without BUNNY_STORAGE_API_KEY writes local only unless QUIZGATE_REQUIRE_BUNNY=1.
 */
export async function upsertDayBatch(
  uuid,
  { today, curriculum_id, day, by_question, by_format, by_curriculum, by_template, schedule, latency, device } = {}
) {
  const dayKey = assertDayKey(day || utcDayKey());
  let prev = readLegacyDayBatch(uuid, dayKey);
  if (bunnyConfigured()) {
    const remote = await getDayBatchInbox(uuid, dayKey);
    if (remote && (!prev || nonNegInt(remote.sync_count) >= nonNegInt(prev.sync_count))) {
      prev = remote;
    }
  }
  const rec = buildDayBatch(
    uuid,
    { today, curriculum_id, day: dayKey, by_question, by_format, by_curriculum, by_template, schedule, latency, device },
    prev,
  );

  let bunny = null;
  if (bunnyConfigured()) {
    bunny = await putDayBatchInbox({ uuid, day: dayKey, body: rec });
    if (!bunny.ok) {
      if (process.env.QUIZGATE_REQUIRE_BUNNY === "1") {
        const err = new Error(bunny.error || "bunny_upload_failed");
        err.code = bunny.error;
        err.detail = bunny.detail;
        throw err;
      }
    }
  } else if (process.env.QUIZGATE_REQUIRE_BUNNY === "1") {
    const err = new Error("bunny_not_configured");
    err.code = "bunny_not_configured";
    throw err;
  }

  // Mirror for public-stats aggregate + offline SI — not the durable SoT.
  const mirror = process.env.QUIZGATE_BATCH_LOCAL_MIRROR !== "0";
  let local_path = null;
  if (mirror) local_path = writeLocalMirror(uuid, rec);

  return {
    ...rec,
    storage: bunny?.ok ? "bunny" : "local",
    bunny: bunny?.ok
      ? { path: bunny.path, url: bunny.url, sha256: bunny.sha256 }
      : bunny && !bunny.ok
        ? { error: bunny.error, detail: bunny.detail }
        : null,
    local_path,
  };
}
