#!/usr/bin/env node
/**
 * QuizGate always-on Intake — https://api.quizgate.app
 * Caches requests, realtime stubs, enqueue, admin 2FA.
 * Does NOT commit the Relay tip (batch is sole writer).
 */
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { enqueue, pendingCount, listPending } from "../lib/queue.mjs";
import { cacheGet, cacheSet, cacheDedupePost } from "../lib/cache.mjs";
import {
  upsertDayBatch,
  assertDayKey,
  listDayBatchesForUuid,
} from "../lib/dayBatch.mjs";
import {
  isUuid,
  loadProfile,
  emptyProfile,
  readAnalysis,
} from "../lib/userStore.mjs";
import { listProfileHistory } from "../lib/profileHistory.mjs";
import { readCurationPolicy } from "../lib/curationPolicy.mjs";
import {
  publicParentPolicy,
  savePolicy,
  recordSharingState,
} from "../lib/policyStore.mjs";
import {
  issueAgentToken,
  agentTokenStatus,
  revokeAgentTokens,
} from "../lib/agentToken.mjs";
import { listParentProposals } from "../lib/volunteerWork.mjs";
import { hashEmailForUuid, normalizeEmail } from "../lib/emailHash.mjs";
import {
  requestOtp,
  verifyOtp,
  persistSession,
  revokeSession,
  requireSessionForUuid,
  purgeExpiredAuth,
} from "../lib/adminAuth.mjs";
import { smtpConfigured as mailReady } from "../lib/mail.mjs";
import { handleMcpHttp, mcpHealthPublic } from "../lib/mcp.mjs";
import { isOpsAuthorized, opsSecretConfigured } from "../lib/opsAuth.mjs";

import { createCurriculumReview } from "../lib/curriculumReview.mjs";
import { createHelpRoom } from "../lib/helpRoom.mjs";
import { createFamilyRoutes } from "../lib/familyRoutes.mjs";
import { familyStore } from "../lib/familyStore.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const MEDIA_CACHE = process.env.QUIZGATE_CACHE_DIR || join(ROOT, ".data/media");
const PORT = Number(process.env.PORT || 8791);
const DEFAULT_ADMIN_ORIGIN = "https://admin.quizgate.app";
const ALLOWED_ADMIN_ORIGINS = new Set([
  process.env.QUIZGATE_ADMIN_ORIGIN || DEFAULT_ADMIN_ORIGIN,
  DEFAULT_ADMIN_ORIGIN,
  "https://quizgate.app",
  "https://www.quizgate.app",
  ...(/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QUIZGATE_HELP_LOCAL_ORIGIN || "") ? [process.env.QUIZGATE_HELP_LOCAL_ORIGIN] : []),
]);

function corsOriginFromReq(req) {
  const origin = String(req?.headers?.origin || "");
  if (origin && ALLOWED_ADMIN_ORIGINS.has(origin)) return origin;
  return process.env.QUIZGATE_ADMIN_ORIGIN || DEFAULT_ADMIN_ORIGIN;
}

function json(res, status, body, extraHeaders = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    ...extraHeaders,
  });
  res.end(payload);
}

function readBody(req, maxBytes = Infinity) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        // Keep draining (without buffering) so the client still receives the 413.
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!tooLarge) return resolve(Buffer.concat(chunks));
      const err = new Error("body_too_large");
      err.code = "body_too_large";
      reject(err);
    });
    req.on("error", reject);
  });
}

function uuidFromPath(urlPath) {
  const m = String(urlPath).match(
    /^\/v1\/users\/([0-9a-fA-F-]{36})(?:\/(profile|events|days|sync|remote|realtime\/[a-z]+))?\/?$/,
  );
  return m ? { uuid: m[1], rest: m[2] || "profile" } : null;
}

async function handleRealtime(kind, buf, contentType) {
  if (kind === "photo" || kind === "vision") {
    const id = randomUUID();
    const ext = /png/i.test(contentType || "") ? ".png" : ".jpg";
    const fp = join(MEDIA_CACHE, `${id}${ext}`);
    writeFileSync(fp, buf);
    return {
      ok: true,
      kind,
      cache_uri: `cache://${id}${ext}`,
      analysis: { labels: ["quiz_worksheet_candidate"], note: "realtime_stub", safe: true },
    };
  }
  if (kind === "transcribe" || kind === "asr") {
    return {
      ok: true,
      kind: "transcribe",
      text: buf.length ? "[realtime stub transcript]" : "",
      model: "stub",
    };
  }
  if (kind === "tts" || kind === "ttv") {
    return { ok: true, kind, audio_uri: null, note: "tts_stub_no_audio" };
  }
  return { ok: false, error: "unknown_realtime_kind" };
}

async function handleRequest(req, res, sendOtp, review, help, family) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;

  if (req.method === "GET" && path === "/health") {
    // Public health: no fleet pending counts (those are ops-scoped).
    return json(res, 200, {
      ok: true,
      service: "quizgate-intake",
      host: "api.quizgate.app",
      tip_writer: "quizgate-batch",
      smtp: mailReady(),
      mcp: mcpHealthPublic(),
    });
  }

  // Parent-owned MCP (Streamable HTTP). Auth on tools/list + tools/call.
  if (path === "/mcp") {
    // /mcp accepts anonymous writes (submit_feedback): keep request bodies small.
    let raw;
    try {
      raw = req.method === "POST" ? await readBody(req, 64 * 1024) : Buffer.alloc(0);
    } catch (e) {
      if (e?.code === "body_too_large") return json(res, 413, { error: "body_too_large" });
      throw e;
    }
    // Last X-Forwarded-For entry is the one our own proxy appended (client-supplied
    // earlier entries are spoofable); fall back to the socket address.
    const xff = String(req.headers["x-forwarded-for"] || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ip = xff.length ? xff[xff.length - 1] : req.socket?.remoteAddress || "";
    const out = await handleMcpHttp(req.method, url, req.headers, raw, { ip });
    if (out.handled) {
      const cors = {
        "access-control-allow-headers":
          "content-type, authorization, x-ops-secret",
        "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
        ...(out.headers || {}),
      };
      if (out.empty) {
        res.writeHead(out.httpStatus || 204, cors);
        return res.end();
      }
      return json(res, out.httpStatus || 200, out.body, cors);
    }
  }

  if (req.method === "OPTIONS") {
    return json(res, 204, "");
  }

  if (req.method === "GET" && path === "/v1/queue/pending") {
    // Fail closed: ops secret required (no anonymous fleet job listing).
    if (!opsSecretConfigured() || !isOpsAuthorized(req)) {
      return json(res, 401, { error: "unauthorized" });
    }
    return json(res, 200, {
      jobs: listPending(Number(url.searchParams.get("limit") || 32)),
    });
  }

  if (path.startsWith("/v1/review/") || path.startsWith("/v1/help/")) {
    let body = {};
    if (req.method === "POST") {
      try {
        body = JSON.parse((await readBody(req, 8192)).toString("utf8"));
        if (!body || Array.isArray(body) || typeof body !== "object") throw new Error("invalid_json");
      } catch (error) {
        return json(res, error.code === "body_too_large" ? 413 : 400, { error: error.code || "invalid_json" });
      }
    }
    const remote = String(req.headers["x-forwarded-for"] || "").split(",").at(-1).trim();
    const out = path.startsWith("/v1/review/")
      ? review(req.method, url, req.headers.authorization, body)
      : await help.handle(req.method, url, req.headers, body, remote || req.socket.remoteAddress);
    return json(res, out.status, out.body);
  }

  // ---------- Admin auth (no enumeration) ----------
  if (path === "/v1/family" || path.startsWith("/v1/family/")) {
    let body = {};
    if (req.method === "POST") {
      try {
        body = JSON.parse((await readBody(req, 512 * 1024)).toString("utf8"));
        if (!body || Array.isArray(body) || typeof body !== "object") throw new Error("invalid_json");
      } catch (err) {
        return json(res, err.code === "body_too_large" ? 413 : 400, { error: err.code || "invalid_json" });
      }
    }
    const ip = String(req.headers["x-forwarded-for"] || "").split(",").at(-1).trim() || req.socket.remoteAddress || "";
    const result = await family(req.method, path, req.headers.authorization, body, ip);
    return json(res, result.status, result.body, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
  }

  if (req.method === "POST" && path === "/v1/admin/otp") {
    const raw = await readBody(req);
    let body;
    try {
      body = JSON.parse(raw.toString("utf8") || "{}");
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const store = familyStore();
    const email = normalizeEmail(body?.email);
    if (store) {
      const remote = String(req.headers["x-forwarded-for"] || "").split(",").at(-1).trim() || req.socket.remoteAddress || "";
      if (!store.rateLimit("admin-otp-ip:" + remote, 30, 600_000) ||
          !store.rateLimit("admin-otp-email:" + email, 5, 600_000)) {
        return json(res, 429, { error: "rate_limited" });
      }
      if (!body?.uuid && email.includes("@")) {
        const id = store.signInDevice(email);
        const otpId = randomUUID().replaceAll("-", "");
        // Do not wait for SMTP or disclose whether the account exists.
        if (id) setImmediate(() => {
          void requestOtp(id, email, sendOtp, otpId).catch(() => {});
        });
        return json(res, 200, { ok: true, otp_id: otpId, expires_in_s: 600 });
      }
    }
    const out = await requestOtp(body?.uuid, body?.email, sendOtp);
    return json(res, out.status || (out.ok ? 200 : 400), out);
  }

  if (req.method === "POST" && path === "/v1/admin/verify") {
    const raw = await readBody(req);
    let body;
    try {
      body = JSON.parse(raw.toString("utf8") || "{}");
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const out = verifyOtp(body?.otp_id, body?.code, {
      remember: Boolean(body?.remember),
    });
    return json(res, out.status || (out.ok ? 200 : 401), out);
  }

  if (req.method === "POST" && path === "/v1/admin/session/persist") {
    const out = persistSession(req.headers.authorization);
    return json(res, out.status || (out.ok ? 200 : 401), out);
  }

  if (req.method === "POST" && path === "/v1/admin/session/logout") {
    revokeSession(req.headers.authorization);
    return json(res, 200, { ok: true });
  }

  const adminHist = path.match(
    /^\/v1\/admin\/users\/([0-9a-fA-F-]{36})\/profile\/history$/,
  );
  if (adminHist && isUuid(adminHist[1]) && req.method === "GET") {
    const uuid = adminHist[1];
    const auth = requireSessionForUuid(req.headers.authorization, uuid);
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    const lim = Number(url.searchParams.get("limit") || 40);
    return json(res, 200, listProfileHistory(uuid, lim));
  }

  const adminStats = path.match(/^\/v1\/admin\/users\/([0-9a-fA-F-]{36})\/(stats|profile)$/);
  if (adminStats && isUuid(adminStats[1])) {
    const uuid = adminStats[1];
    const kind = adminStats[2];
    const auth = requireSessionForUuid(req.headers.authorization, uuid);
    if (!auth.ok) return json(res, auth.status, { error: auth.error });

    if (req.method === "GET" && kind === "stats") {
      const profile = loadProfile(uuid) || emptyProfile(uuid);
      return json(res, 200, {
        user_uuid: uuid,
        profile: {
          curriculum_id: profile.curriculum_id,
          // Latest gateway analysis (level-up proposal); profile.readiness is retired.
          analysis: readAnalysis(uuid),
          settings: profile.settings,
          admin: {
            ai_enabled: Boolean(profile.admin?.ai_enabled || profile.remote_ai),
            human_enabled: Boolean(profile.admin?.human_enabled),
            has_email: Boolean(profile.admin?.email_hash),
            ...readCurationPolicy(uuid),
          },
          updated_at_ms: profile.updated_at_ms,
        },
        days: listDayBatchesForUuid(uuid, 90),
        events: [],
      });
    }
    if (req.method === "GET" && kind === "profile") {
      const profile = loadProfile(uuid) || emptyProfile(uuid);
      return json(res, 200, profile);
    }
    if (req.method === "PATCH" && kind === "profile") {
      if (familyStore()?.install(uuid.toLowerCase())?.retired != null) {
        return json(res, 409, { error: "device_retired" });
      }
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw.toString("utf8") || "{}");
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      const job = enqueue({
        type: "admin_settings",
        user_uuid: uuid,
        actor: "human_admin",
        patch: {
          curriculum_id: body.curriculum_id,
          interval_ms: body.interval_ms,
          jitter_ms: body.jitter_ms,
          performance_preference: body.performance_preference,
          time_earn_cap_minutes: body.time_earn_cap_minutes,
          stats_day_barrier_hour: body.stats_day_barrier_hour,
          curriculum_level: body.curriculum_level,
          level_up_min_accuracy_pct: body.level_up_min_accuracy_pct,
          level_up_min_correct: body.level_up_min_correct,
          level_up_max_skip_pct: body.level_up_max_skip_pct,
          mix_curriculum_ids: body.mix_curriculum_ids,
          mix_ask_pct: body.mix_ask_pct,
          mix_weights: body.mix_weights,
          auto_level_up: body.auto_level_up,
          pack_levels: body.pack_levels,
          hint_mode: body.hint_mode,
          hint_delay_ms: body.hint_delay_ms,
          hint_pulse_ms: body.hint_pulse_ms,
          hint_period_ms: body.hint_period_ms,
          hint_strong_after_ms: body.hint_strong_after_ms,
          hint_blocks_after_ms: body.hint_blocks_after_ms,
          hint_blocks_enabled: body.hint_blocks_enabled,
          wrongChoiceLockMs: body.wrongChoiceLockMs,
          content_hints: body.content_hints,
        },
      });
      return json(res, 202, { ok: true, queued: true, job_id: job.id });
    }
  }

  const curationRoute = path.match(
    /^\/v1\/admin\/users\/([0-9a-fA-F-]{36})\/curation-policy$/,
  );
  if (curationRoute && isUuid(curationRoute[1])) {
    const uuid = curationRoute[1];
    const auth = requireSessionForUuid(req.headers.authorization, uuid);
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    if (req.method === "GET") {
      return json(res, 200, publicParentPolicy(uuid));
    }
    if (req.method === "PATCH" || req.method === "PUT") {
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw.toString("utf8") || "{}");
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      try {
        savePolicy(
          uuid,
          {
            community_open: body.community_open,
            community_consent: body.community_consent,
            rules: body.rules,
          },
          auth.session?.kind === "agent_token" ? "parent_agent" : "human_admin",
        );
      } catch (err) {
        return json(res, 400, { error: String(err?.message || err) });
      }
      return json(res, 200, publicParentPolicy(uuid));
    }
  }

  const agentTokenRoute = path.match(
    /^\/v1\/admin\/users\/([0-9a-fA-F-]{36})\/agent-token$/,
  );
  if (agentTokenRoute && isUuid(agentTokenRoute[1])) {
    const uuid = agentTokenRoute[1];
    const auth = requireSessionForUuid(req.headers.authorization, uuid);
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    if (auth.session?.kind === "agent_token") {
      return json(res, 403, { error: "session_required" });
    }
    if (req.method === "GET") {
      return json(res, 200, agentTokenStatus(uuid));
    }
    if (req.method === "POST") {
      const issued = issueAgentToken(uuid);
      return json(res, 200, {
        ok: true,
        token: issued.token,
        prefix: issued.prefix,
        created_at_ms: issued.created_at_ms,
        note: "Shown once. Store it in the connector settings, never in a chat message.",
      });
    }
    if (req.method === "DELETE") {
      return json(res, 200, { ok: true, revoked: revokeAgentTokens(uuid) });
    }
  }

  const proposalRoute = path.match(
    /^\/v1\/admin\/users\/([0-9a-fA-F-]{36})\/volunteer-proposals$/,
  );
  if (proposalRoute && isUuid(proposalRoute[1]) && req.method === "GET") {
    const uuid = proposalRoute[1];
    const auth = requireSessionForUuid(req.headers.authorization, uuid);
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    return json(res, 200, { proposals: listParentProposals(uuid) });
  }

  const u = uuidFromPath(path);
  if (!u || !isUuid(u.uuid)) {
    if (path.startsWith("/v1/")) return json(res, 404, { error: "not_found" });
    return json(res, 404, { error: "not_found", hint: "https://api.quizgate.app/health" });
  }

  const store = familyStore();
  const enrollment = store?.install(u.uuid.toLowerCase());
  if (enrollment?.secret_hash && req.method === "GET" && u.rest === "profile") {
    const secret = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || "")?.[1];
    if (!store.acceptsDevice(u.uuid.toLowerCase(), secret)) {
      return json(res, 403, { error: "device_access_required" });
    }
  }
  // Managed history is private. Legacy clients may still read their own settings.
  if (enrollment && ((req.method === "GET" && u.rest === "days") ||
      (req.method === "POST" && u.rest === "sync") ||
      (enrollment.retired != null && req.method === "POST"))) {
    return json(res, 403, { error: "use_managed_device_access" });
  }

  // --- GET profile / events / days ---
  if (req.method === "GET") {
    const cacheKey = `${u.uuid}:${u.rest}`;
    const cached = cacheGet("get", cacheKey, 15_000);
    if (cached) return json(res, 200, cached, { "x-quizgate-cache": "hit" });

    if (u.rest === "profile") {
      const stored = loadProfile(u.uuid) || emptyProfile(u.uuid);
      // profile.readiness is retired; the gateway analyzer's proposal is users/<uuid>/analysis.json.
      const { readiness: _retired, ...standing } = stored;
      const { admin: _privateAdmin, ...deviceStanding } = standing;
      const profile = { ...deviceStanding, analysis: readAnalysis(u.uuid) };
      cacheSet("get", cacheKey, profile);
      return json(res, 200, profile, { "x-quizgate-cache": "miss" });
    }
    if (u.rest === "days") {
      const body = {
        user_uuid: u.uuid,
        days: listDayBatchesForUuid(u.uuid, 30),
        source: "tip",
      };
      cacheSet("get", cacheKey, body);
      return json(res, 200, body);
    }
    if (u.rest === "events") {
      // Event trails are never stored; day rollups live in the tip (users/<uuid>/days).
      const body = {
        user_uuid: u.uuid,
        lines: [],
        deprecated: true,
        note: "use_tip_days",
      };
      cacheSet("get", cacheKey, body);
      return json(res, 200, body);
    }
  }

  // --- POST remote: enable AI + optional parent email (hash only on tip via batch) ---
  if (req.method === "POST" && u.rest === "remote") {
    const raw = await readBody(req);
    let payload;
    try {
      payload = JSON.parse(raw.toString("utf8") || "{}");
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const ai = payload.ai_enabled !== false && payload.remote_ai !== false;
    let emailHash = null;
    let human = false;
    let notifyEmail = null;
    if (payload.email) {
      try {
        notifyEmail = normalizeEmail(payload.email);
        emailHash = hashEmailForUuid(notifyEmail, u.uuid);
        human = true;
      } catch {
        return json(res, 400, { error: "invalid_email" });
      }
    }
    const store = familyStore();
    if (store) {
      const prior = loadProfile(u.uuid)?.admin?.email_hash || null;
      try {
        emailHash = store.reserveEmail(u.uuid.toLowerCase(), prior, emailHash);
        human = Boolean(emailHash);
      } catch (err) {
        if (!err.status) throw err;
        return json(res, err.status, { error: err.code });
      }
    }
    const job = enqueue({
      type: "remote_register",
      user_uuid: u.uuid,
      ai_enabled: ai,
      human_enabled: human,
      email_hash: emailHash,
      // Ephemeral queue only — batch uses this to send welcome mail after tip
      // commit of email_hash. Never written to tip profile.json.
      notify_email: notifyEmail,
    });
    try {
      recordSharingState(u.uuid, ai, "tablet");
    } catch {
      /* policy dir may be unavailable; volunteer access fail-closes later */
    }
    return json(res, 202, {
      ok: true,
      queued: true,
      job_id: job.id,
      human_enabled: human,
      ai_enabled: ai,
      admin_url: "https://admin.quizgate.app",
    });
  }

  // --- POST sync ---
  if (req.method === "POST" && u.rest === "sync") {
    // Day stats moved to the Relay gateway (batch_stats, one commit per UUID per hour).
    // Legacy Bunny/Intake write path only when explicitly re-enabled.
    if (process.env.QUIZGATE_LEGACY_SYNC !== "1") {
      return json(res, 410, {
        error: "moved",
        detail: "day stats upload to the Relay gateway batch_stats tool",
        tool: "batch_stats",
      });
    }
    const raw = await readBody(req);
    const hash = createHash("sha256").update(raw).digest("hex");
    const dedupe = cacheDedupePost("sync", `${u.uuid}:${hash}`, 30_000);
    if (dedupe.duplicate) {
      return json(res, 200, { ...dedupe.value, deduped: true });
    }
    let payload;
    try {
      payload = JSON.parse(raw.toString("utf8") || "{}");
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    if (payload.user_uuid && payload.user_uuid !== u.uuid) {
      return json(res, 400, { error: "uuid_mismatch" });
    }
    const curriculumId =
      payload.curriculumId ||
      payload.curriculum_id ||
      payload.prefs?.curriculum_id ||
      null;
    const today = payload.today || null;
    const day = payload.day == null || payload.day === "" ? null : payload.day;
    if (day != null) {
      try {
        assertDayKey(day);
      } catch {
        return json(res, 400, { error: "invalid_day" });
      }
    }
    // Day aggregate → Bunny inbox (SoT); local mirror optional. Never the tip.
    let day_batch = null;
    try {
      day_batch = await upsertDayBatch(u.uuid, {
        today,
        curriculum_id: curriculumId,
        day,
        by_question: payload.by_question || payload.byQuestion || null,
        by_format: payload.by_format || payload.byFormat || null,
        by_curriculum: payload.by_curriculum || payload.byCurriculum || null,
        by_template: payload.by_template || payload.byTemplate || null,
        schedule: payload.schedule || null,
        latency: payload.latency || null,
        device: payload.device || null,
      });
    } catch (err) {
      const code = err?.code || "day_batch_write_failed";
      const status =
        code === "bunny_not_configured" || String(code).startsWith("bunny_")
          ? 502
          : 500;
      return json(res, status, {
        error: code,
        detail: String(err?.detail || err?.message || err),
      });
    }
    const job = enqueue({
      type: "progress_sync",
      user_uuid: u.uuid,
      payload: {
        schema:
          payload.schemaVersion ||
          payload.schema_version ||
          payload.schema ||
          3,
        day: day_batch.day,
        today,
        recent_quiz: payload.recentQuiz || payload.recent_quiz || [],
        recent_schedule: payload.recentSchedule || payload.recent_schedule || [],
        performance: payload.performance || null,
        curriculum_id: curriculumId,
        by_curriculum: day_batch.by_curriculum || payload.by_curriculum || payload.byCurriculum || null,
        interval_ms:
          payload.intervalMs ||
          payload.interval_ms ||
          payload.prefs?.interval_ms ||
          null,
        jitter_ms:
          payload.jitterMs ||
          payload.jitter_ms ||
          payload.prefs?.jitter_ms ||
          null,
        built_at: payload.builtAt || payload.built_at || Date.now(),
        // SI fuel: Bunny (or local mirror) ref — not tip git.
        payload_ref: day_batch.bunny?.path || day_batch.local_path || null,
        storage: day_batch.storage,
        bunny_url: day_batch.bunny?.url || null,
      },
      skills: ["readiness", "frequency", "curriculum"],
    });
    enqueue({
      type: "intake_gather",
      user_uuid: u.uuid,
      parent_job: job.id,
      skills: ["ticket_gather"],
      note: "lightweight_intake",
      payload: {
        day: day_batch.day,
        payload_ref: day_batch.bunny?.path || day_batch.local_path || null,
        storage: day_batch.storage,
      },
    });
    const result = {
      ok: true,
      queued: true,
      job_id: job.id,
      pending_jobs: pendingCount(),
      day_batch: {
        day: day_batch.day,
        sync_count: day_batch.sync_count,
        storage: day_batch.storage,
        bunny_path: day_batch.bunny?.path || null,
      },
    };
    cacheSet("sync", `${u.uuid}:${hash}`, result);
    return json(res, 202, result);
  }

  if (req.method === "POST" && String(u.rest).startsWith("realtime/")) {
    const kind = String(u.rest).slice("realtime/".length);
    const raw = await readBody(req);
    const out = await handleRealtime(kind, raw, req.headers["content-type"]);
    if (url.searchParams.get("enqueue") === "1" && out.ok) {
      const job = enqueue({
        type: "realtime_followup",
        user_uuid: u.uuid,
        kind,
        cache_uri: out.cache_uri || null,
        skills: ["content", "research"],
      });
      out.job_id = job.id;
    }
    return json(res, out.ok ? 200 : 400, out);
  }

  return json(res, 405, { error: "method_not_allowed" });
}

export function createIntakeServer({ sendOtp, review = createCurriculumReview({
  dir: process.env.QUIZGATE_REVIEW_DIR,
  catalogDir: process.env.QUIZGATE_REVIEW_CATALOG_DIR || resolve(ROOT, "../site/curricula"),
  ownerToken: process.env.QUIZGATE_REVIEW_OWNER_TOKEN,
  mailReady: process.env.QUIZGATE_REVIEW_MAIL_READY === "1",
}), help = createHelpRoom(), family = createFamilyRoutes() } = {}) {
  mkdirSync(MEDIA_CACHE, { recursive: true });
  const server = createServer((req, res) => {
    res.setHeader("access-control-allow-origin", corsOriginFromReq(req));
    res.setHeader("vary", "Origin");
    handleRequest(req, res, sendOtp, review, help, family).catch(() => {
      console.error("quizgate-intake: request failed");
      if (res.headersSent) {
        res.destroy();
        return;
      }
      json(res, 500, { error: "internal_error" });
    });
  });
  const purgeTimer = setInterval(() => {
    try {
      purgeExpiredAuth();
    } catch {
      /* */
    }
  }, 60_000).unref();
  server.once("close", () => { clearInterval(purgeTimer); help.close(); });
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  createIntakeServer().listen(PORT, () => {
    console.log(`quizgate-intake listening :${PORT} (api.quizgate.app) smtp=${mailReady()}`);
  });
}
