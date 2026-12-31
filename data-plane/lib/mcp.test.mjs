import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";

const root = mkdtempSync(join(tmpdir(), "qg-mcp-"));
const authDir = join(root, "auth");
const queueDir = join(root, "queue");
const usersRoot = join(root, "users");
const cacheDir = join(root, "cache");
process.env.QUIZGATE_AUTH_DIR = authDir;
process.env.QUIZGATE_QUEUE_DIR = queueDir;
process.env.QUIZGATE_USERS_ROOT = usersRoot;
process.env.QUIZGATE_POLICY_DIR = join(root, "policy");
process.env.QUIZGATE_CACHE_DIR = cacheDir;
process.env.QUIZGATE_BATCH_DIR = join(root, "batches");
process.env.QUIZGATE_OPS_SECRET = "test-ops-secret-xyz";
delete process.env.BUNNY_STORAGE_API_KEY;
delete process.env.QUIZGATE_BATCH_APPLY_TIP;
delete process.env.QUIZGATE_PUBLISH_REMOTES;

mkdirSync(join(authDir, "sessions"), { recursive: true });
mkdirSync(join(queueDir, "pending"), { recursive: true });
mkdirSync(join(usersRoot, "users"), { recursive: true });
mkdirSync(join(root, "batches"), { recursive: true });

const UUID = "2fa33c7a-0c45-436c-8a2a-bf5d48328c12";
const OTHER = "851f35c3-2432-4e44-81cd-84050a403e50";

function seedSession(uuid = UUID) {
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  writeFileSync(
    join(authDir, "sessions", `${token}.json`),
    JSON.stringify({
      token,
      uuid: uuid.toLowerCase(),
      email_norm: "parent@example.com",
      created_at_ms: Date.now(),
      persistent: true,
      expires_at_ms: null,
    }),
  );
  return token;
}

function enqueueJob(uuid, day, type = "progress_sync") {
  const id = randomUUID();
  const job = {
    id,
    type,
    user_uuid: uuid,
    state: "pending",
    created_at_ms: Date.now(),
    updated_at_ms: Date.now(),
    payload: {
      schema: 3,
      day,
      today: { asked: 2, right: 1, wrong: 1, skipped: 0 },
    },
  };
  writeFileSync(join(queueDir, "pending", `${id}.json`), JSON.stringify(job, null, 2));
  return id;
}

const {
  handleMcpRpc,
  handleMcpHttp,
  mcpHealthPublic,
  parentToolCount,
} = await import("./mcp.mjs");
const { enqueue } = await import("./queue.mjs");
const { writeDayBatch } = await import("./dayBatch.mjs");
const { emptyProfile } = await import("./userStore.mjs");

describe("quizgate parent MCP", () => {
  after(() => {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      /* */
    }
  });

  it("public health has toolCount and no PII", () => {
    const h = mcpHealthPublic();
    assert.equal(h.mcpEnabled, true);
    assert.equal(h.toolCount, parentToolCount());
    assert.equal(h.auth, "parent_admin_bearer");
  });

  it("tools/list with no Authorization is public: submit_feedback only", async () => {
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      {},
    );
    assert.equal(out.httpStatus, 200);
    assert.deepEqual(out.body.result.tools.map((t) => t.name), ["submit_feedback"]);
  });

  it("tools/list rejects an invalid Bearer with WWW-Authenticate", async () => {
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      { authorization: "Bearer not-a-real-token" },
    );
    assert.equal(out.httpStatus, 401);
    assert.equal(out.body.error.message, "unauthorized");
    assert.match(out.headers["WWW-Authenticate"], /Bearer realm="quizgate-mcp"/);
  });

  it("GET /mcp without health returns 405 Allow", async () => {
    const url = new URL("http://localhost/mcp");
    const out = await handleMcpHttp("GET", url, {}, Buffer.alloc(0));
    assert.equal(out.handled, true);
    assert.equal(out.httpStatus, 405);
    assert.equal(out.empty, true);
    assert.match(out.headers.Allow, /POST/);
  });

  it("notifications/initialized returns 202 empty (no JSON-RPC body)", async () => {
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      {},
    );
    assert.equal(out.httpStatus, 202);
    assert.equal(out.empty, true);
    assert.equal(out.body, undefined);
  });

  it("initialize echoes 2025-03-26 when requested", async () => {
    const out = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } },
      },
      {},
    );
    assert.equal(out.httpStatus, 200);
    assert.equal(out.body.result.protocolVersion, "2025-03-26");
  });

  it("tools/list returns parent tools with Bearer", async () => {
    const token = seedSession(UUID);
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      { authorization: "Bearer " + token },
    );
    assert.equal(out.httpStatus, 200);
    const names = out.body.result.tools.map((t) => t.name);
    assert.deepEqual(names, [
      "health",
      "my_stats",
      "my_recent_questions",
      "my_day_batch",
      "my_pending",
      "curate_mine",
      "submit_feedback",
    ]);
  });

  it("health + my_pending are uuid-scoped", async () => {
    enqueueJob(UUID, "2026-12-17");
    enqueueJob(OTHER, "2026-12-17");
    const token = seedSession(UUID);
    const headers = { authorization: "Bearer " + token };
    const health = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "health", arguments: {} },
      },
      headers,
    );
    assert.equal(health.body.result.structuredContent.user_uuid, UUID);
    assert.ok(health.body.result.structuredContent.pending_jobs >= 1);

    const pending = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "my_pending", arguments: { limit: 32 } },
      },
      headers,
    );
    const jobs = pending.body.result.structuredContent.jobs;
    assert.ok(jobs.every((j) => j.user_uuid === UUID));
    assert.ok(!jobs.some((j) => j.user_uuid === OTHER));
  });

  it("curate_mine drains only this uuid and hides fleet pending", async () => {
    const mine = enqueueJob(UUID, "2026-12-16");
    const theirs = enqueueJob(OTHER, "2026-12-16");
    const token = seedSession(UUID);
    const out = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "curate_mine", arguments: { limit: 32 } },
      },
      { authorization: "Bearer " + token },
    );
    assert.equal(out.httpStatus, 200);
    const sc = out.body.result.structuredContent;
    assert.ok(sc.drained >= 1);
    assert.ok(sc.results.every((r) => r.ok));
    assert.equal(Object.hasOwn(sc, "pending_left_fleet"), false);
    assert.ok(!String(out.body.result.content?.[0]?.text || "").includes("pending_left_fleet"));
    // mine gone, other remains
    const { existsSync } = await import("node:fs");
    assert.equal(existsSync(join(queueDir, "pending", `${mine}.json`)), false);
    assert.equal(existsSync(join(queueDir, "pending", `${theirs}.json`)), true);
  });

  it("ops secret unlocks fleet tools", async () => {
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 6, method: "tools/list", params: {} },
      { authorization: "Bearer test-ops-secret-xyz" },
    );
    assert.equal(out.httpStatus, 200);
    const names = out.body.result.tools.map((t) => t.name);
    assert.ok(names.includes("drain_all"));
    assert.ok(names.includes("queue_pending_all"));
  });

  it("GET /mcp?health=1 via handleMcpHttp", async () => {
    const url = new URL("http://localhost/mcp?health=1");
    const out = await handleMcpHttp("GET", url, {}, Buffer.alloc(0));
    assert.equal(out.handled, true);
    assert.equal(out.body.mcpEnabled, true);
  });

  it("my_stats exposes by_curriculum without question splits", async () => {
    writeDayBatch(UUID, {
      day: "2026-12-18",
      curriculum_id: "first-access",
      today: { asked: 20, right: 19, wrong: 1, skipped: 0 },
      by_question: { m01: { shown: 2, correct: 2, wrong: 0, skipped: 0 } },
      by_curriculum: {
        "first-access": { shown: 20, correct: 19, wrong: 1, skipped: 0 },
      },
    });
    const token = seedSession(UUID);
    const out = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "my_stats", arguments: { days: 14 } },
      },
      { authorization: "Bearer " + token },
    );
    const sc = out.body.result.structuredContent;
    assert.equal(sc.days[0].by_curriculum["first-access"].correct, 19);
    assert.equal(sc.days[0].by_question, undefined);
    assert.equal(sc.live_readiness.pack_mastery, "known");
  });

  it("my_stats follows the published subject ladder for packs beyond the bundled set", async () => {
    const uuid = randomUUID();
    const user = join(usersRoot, "users", uuid);
    mkdirSync(user, { recursive: true });
    writeFileSync(join(user, "profile.json"), JSON.stringify({
      curriculum_id: "math-upper",
      settings: { level_up_min_accuracy_pct: 80 },
    }));
    writeDayBatch(uuid, {
      day: new Date().toISOString().slice(0, 10),
      today: { asked: 20, right: 19, wrong: 1, skipped: 0, first_try: 19, missed: 1 },
      by_curriculum: {
        "math-upper": { shown: 20, correct: 19, wrong: 1, skipped: 0, first_try: 19, missed: 1 },
      },
    });
    const token = seedSession(uuid);
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "my_stats" } },
      { authorization: "Bearer " + token },
    );
    assert.equal(out.httpStatus, 200);
    const readiness = out.body.result.structuredContent.live_readiness;
    assert.equal(readiness.level_up.thresholds.min_accuracy_pct, 80);
    assert.equal(readiness.next_curriculum_id, "math-middle");
  });

  it("my_stats: per-question basis, stale tip readiness, no recent_n, null skip cap, window maps", async () => {
    const batch = {
      day: "2026-12-19",
      curriculum_id: "first-access",
      today: { asked: 18, right: 12, wrong: 9, skipped: 1, first_try: 7, missed: 5 },
      by_format: {
        choice: { shown: 8, correct: 7, wrong: 3, skipped: 0, first_try: 5, missed: 2 },
        equation: { shown: 10, correct: 5, wrong: 6, skipped: 1, first_try: 1, missed: 4 },
      },
      by_template: {
        next_in_sequence: { shown: 10, correct: 9, wrong: 8, skipped: 0, first_try: 3, missed: 5 },
        picture_match: { shown: 4, correct: 3, wrong: 1, skipped: 1, first_try: 4, missed: 0 },
      },
      device: { model: "samsung SM-X210" },
    };
    writeDayBatch(UUID, batch);
    // Simulate a day stored before the casing fix.
    const { readFileSync, writeFileSync: wf } = await import("node:fs");
    const fp = join(root, "batches", "2026-12-19", `${UUID}.json`);
    const stored = JSON.parse(readFileSync(fp, "utf8"));
    stored.device = { model: "samsung SM-X210" };
    wf(fp, JSON.stringify(stored));

    const token = seedSession(UUID);
    const out = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "my_stats", arguments: { days: 14 } },
      },
      { authorization: "Bearer " + token },
    );
    const sc = out.body.result.structuredContent;
    const day = sc.days.find((d) => d.day === "2026-12-19");
    assert.equal(day.today.first_try, 7);
    assert.equal(day.device.model, "Samsung SM-X210");
    assert.equal(day.by_template.next_in_sequence.first_try, 3);
    assert.equal(day.counts_consistent, true);
    assert.equal(day.shown_total, 18);
    // live_readiness: no dead recent_n; shares the level-up basis.
    assert.equal(sc.live_readiness.recent_n, undefined);
    assert.equal(sc.live_readiness.accuracy_basis, "first_try_per_question");
    assert.equal(sc.live_readiness.level_up.thresholds.max_skip_pct, null);
    assert.ok(sc.live_readiness.score > 0);
    // profile.readiness is retired; analysis comes from the tip (none written yet).
    assert.equal(sc.profile.readiness, undefined);
    assert.equal(sc.profile.analysis, null);
    // Window rollups by format / template + derived hints.
    assert.equal(sc.window.by_format.equation.shown, 10);
    assert.equal(sc.window.by_template.next_in_sequence.missed, 5);
    assert.ok(sc.live_hints.includes("frustrating:next_in_sequence"));
    assert.ok(sc.live_hints.includes("frustrating:format:equation"));
  });

  it("my_stats excludes an inconsistent day's breakdowns and labels the window", async () => {
    const uuid = "7c2c3a0f-5b63-4d17-8b7f-6e6b1a8b2d21";
    const dir = join(usersRoot, "users", uuid);
    mkdirSync(join(dir, "days"), { recursive: true });
    // Closed day, one denominator everywhere.
    writeFileSync(
      join(dir, "days", "2026-12-19.json"),
      JSON.stringify({
        day: "2026-12-19",
        updated_at_ms: 1_800_000_500_000,
        today: { asked: 10, right: 5, wrong: 6, skipped: 1 },
        by_format: { choice: { shown: 10, correct: 5, wrong: 6, skipped: 1 } },
        by_curriculum: { "first-access": { shown: 10, correct: 5, wrong: 6, skipped: 1 } },
      }),
    );
    // First-of-day snapshot: today.asked 0 but by_format saw one shown (two device snapshots).
    writeFileSync(
      join(dir, "days", "2026-12-20.json"),
      JSON.stringify({
        day: "2026-12-20",
        updated_at_ms: 1_800_000_000_000,
        today: { asked: 0, right: 0, wrong: 0, skipped: 0 },
        by_format: { choice: { shown: 1, correct: 0, wrong: 0, skipped: 0 } },
      }),
    );
    const token = seedSession(uuid);
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 31, method: "tools/call", params: { name: "my_stats", arguments: {} } },
      { authorization: "Bearer " + token },
    );
    const sc = out.body.result.structuredContent;
    assert.equal(sc.window.asked, 10);
    assert.equal(sc.window.by_format.choice.shown, 10, "orphan shown:1 is not summed");
    assert.equal(sc.window.by_curriculum["first-access"].shown, 10);
    assert.deepEqual(sc.window.breakdown_excluded_days, [
      { day: "2026-12-20", asked: 0, by_format_shown: 1, reason: "shown_mismatch" },
    ]);
    assert.equal(sc.window.days, 2);
    assert.equal(sc.window.from, "2026-12-19");
    assert.equal(sc.window.to, "2026-12-20");
    // Settings-only stamp is named as such; stats freshness lives elsewhere.
    assert.ok("settings_updated_at_ms" in sc.profile);
    assert.equal(sc.days[1].source, "tip");
    assert.ok(sc.counts_note.includes("wrong taps"));
    assert.equal(sc.window.abandoned, 4, "asked 10 - solved 5 - skipped 1");
    assert.equal(sc.days[0].today.abandoned, 4);
    assert.equal(sc.days[0].outcome_consistent, true);
  });

  it("my_stats lists days with no by_format and flags skips > asked", async () => {
    const uuid = "9a1b2c3d-4e5f-4678-9abc-def012345678";
    const dir = join(usersRoot, "users", uuid);
    mkdirSync(join(dir, "days"), { recursive: true });
    writeFileSync(
      join(dir, "days", "2026-11-26.json"),
      JSON.stringify({
        day: "2026-11-26",
        updated_at_ms: 1,
        today: { asked: 35, right: 10, wrong: 8, skipped: 4 },
      }),
    );
    writeFileSync(
      join(dir, "days", "2026-11-28.json"),
      JSON.stringify({
        day: "2026-11-28",
        updated_at_ms: 2,
        today: { asked: 6, right: 3, wrong: 0, skipped: 7 },
        by_format: {
          equation: { shown: 1, correct: 0, wrong: 0, skipped: 1 },
          choice: { shown: 5, correct: 3, wrong: 0, skipped: 6 },
        },
      }),
    );
    writeFileSync(
      join(dir, "days", "2026-12-18.json"),
      JSON.stringify({
        day: "2026-12-18",
        updated_at_ms: 3,
        today: { asked: 10, right: 5, wrong: 6, skipped: 1, first_try: 4, missed: 4 },
        by_format: { choice: { shown: 10, correct: 5, wrong: 6, skipped: 1, first_try: 4, missed: 4 } },
        by_template: { next_in_sequence: { shown: 10, correct: 5, wrong: 6, skipped: 1 } },
      }),
    );
    const token = seedSession(uuid);
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 41, method: "tools/call", params: { name: "my_stats", arguments: { days: 30 } } },
      { authorization: "Bearer " + token },
    );
    const sc = out.body.result.structuredContent;
    assert.equal(sc.window.asked, 51);
    assert.ok(sc.window.breakdown_missing_days.some((d) => d.day === "2026-11-26" && d.reason === "no_by_format"));
    const skippedDay = sc.days.find((d) => d.day === "2026-11-28");
    assert.equal(skippedDay.counts_consistent, false);
    const shown = Object.values(sc.window.by_format).reduce((n, c) => n + c.shown, 0);
    const extra = [...sc.window.breakdown_excluded_days, ...sc.window.breakdown_missing_days]
      .reduce((n, d) => n + d.asked, 0);
    assert.equal(shown + extra, sc.window.asked);
    assert.equal(sc.window.by_template_coverage.shown, 10);
    assert.equal(sc.live_hints_coverage.low, true);
    assert.deepEqual(sc.live_readiness.window_days.days, 3);
  });

  it("my_recent_questions is uuid-scoped and joins catalog text", async () => {
    writeDayBatch(UUID, {
      day: "2026-12-21",
      curriculum_id: "first-access",
      today: { asked: 2, right: 1, wrong: 1, skipped: 0 },
      by_question: {
        "fa.k.nf123": { shown: 2, correct: 1, wrong: 1, skipped: 0, first_try: 1, missed: 1 },
      },
      by_format: { choice: { shown: 2, correct: 1, wrong: 1, skipped: 0 } },
    });
    const token = seedSession(UUID);
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 42, method: "tools/call", params: { name: "my_recent_questions", arguments: {} } },
      { authorization: "Bearer " + token },
    );
    const sc = out.body.result.structuredContent;
    assert.equal(sc.user_uuid, UUID);
    const row = sc.questions.find((q) => q.qid === "fa.k.nf123");
    assert.ok(row, "qid present");
    assert.equal(row.spoken, "Count. What comes next?");
    assert.ok(String(row.display).includes("_"));
    const other = seedSession(OTHER);
    const denied = await handleMcpRpc(
      { jsonrpc: "2.0", id: 43, method: "tools/call", params: { name: "my_recent_questions", arguments: {} } },
      { authorization: "Bearer " + other },
    );
    const otherSc = denied.body.result.structuredContent;
    assert.equal(otherSc.user_uuid, OTHER);
    assert.equal((otherSc.questions || []).some((q) => q.qid === "fa.k.nf123"), false);
  });

  it("my_stats and my_day_batch read gateway-written tip days + analysis", async () => {
    const uuid = "6b1b2f9e-4a52-4c06-9a6e-5d5a0f7a1c10";
    const dir = join(usersRoot, "users", uuid);
    mkdirSync(join(dir, "days"), { recursive: true });
    writeFileSync(
      join(dir, "days", "2026-12-20.json"),
      JSON.stringify({
        day: "2026-12-20",
        sync_count: 2,
        updated_at_ms: 1_800_000_000_000,
        today: { asked: 12, right: 10, wrong: 2, skipped: 0, first_try: 9, missed: 1 },
        by_format: { choice: { shown: 12, correct: 10, wrong: 2, skipped: 0, first_try: 9, missed: 1 } },
      }),
    );
    writeFileSync(
      join(dir, "analysis.json"),
      JSON.stringify({
        schema: "quizgate.analysis.v1",
        level_up: { eligible: true },
        proposal: { next_level: 1, applied: false, requires_parent_confirm: true },
      }),
    );
    const token = seedSession(uuid);
    const stats = await handleMcpRpc(
      { jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "my_stats", arguments: {} } },
      { authorization: "Bearer " + token },
    );
    const sc = stats.body.result.structuredContent;
    assert.equal(sc.days.length, 1);
    assert.equal(sc.days[0].today.first_try, 9);
    assert.equal(sc.days[0].received_at_ms, 1_800_000_000_000);
    assert.equal(sc.profile.analysis.proposal.next_level, 1);
    assert.equal(sc.profile.analysis.proposal.applied, false);
    const one = await handleMcpRpc(
      { jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "my_day_batch", arguments: { day: "2026-12-20" } } },
      { authorization: "Bearer " + token },
    );
    assert.equal(one.body.result.structuredContent.batch.today.asked, 12);
  });

  it("volunteer tools use opaque request IDs and hide accounts without consent", async () => {
    process.env.QUIZGATE_COMMUNITY_CURATOR_TOKEN = "community-test-token";
    const { savePolicy } = await import("./policyStore.mjs");
    savePolicy(UUID, {
      sharing_enabled: true,
      community_consent: true,
      community_open: true,
      rules: "Recommend only.",
    });
    const openJob = enqueueJob(UUID, "2026-12-18");
    savePolicy(OTHER, {
      sharing_enabled: true,
      community_consent: false,
      community_open: true,
    });
    enqueueJob(OTHER, "2026-12-18");
    const listed = await handleMcpRpc(
      { jsonrpc: "2.0", id: 30, method: "tools/list", params: {} },
      { authorization: "Bearer community-test-token" },
    );
    const names = listed.body.result.tools.map((t) => t.name);
    assert.ok(names.includes("volunteer_pending"));
    assert.equal(names.includes("my_stats"), false);
    const pending = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: { name: "volunteer_pending", arguments: { limit: 32 } },
      },
      { authorization: "Bearer community-test-token" },
    );
    const requests = pending.body.result.structuredContent.requests;
    const raw = JSON.stringify(pending.body);
    assert.equal(raw.includes(UUID), false);
    assert.equal(raw.includes(OTHER), false);
    assert.ok(requests.length >= 1);
    const requestId = requests[0].request_id;
    const got = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 32,
        method: "tools/call",
        params: { name: "volunteer_get", arguments: { request_id: requestId } },
      },
      { authorization: "Bearer community-test-token" },
    );
    assert.equal(JSON.stringify(got.body).includes(UUID), false);
    savePolicy(UUID, { community_open: false });
    const refused = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 33,
        method: "tools/call",
        params: { name: "volunteer_get", arguments: { request_id: requestId } },
      },
      { authorization: "Bearer community-test-token" },
    );
    assert.equal(refused.body.result.isError, true);
    const { existsSync } = await import("node:fs");
    assert.equal(existsSync(join(queueDir, "pending", `${openJob}.json`)), true);
    delete process.env.QUIZGATE_COMMUNITY_CURATOR_TOKEN;
  });

  it("unknown tool returns -32601", async () => {
    const token = seedSession(UUID);
    const out = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "drain_all", arguments: {} },
      },
      { authorization: "Bearer " + token },
    );
    assert.equal(out.body.error.code, -32601);
  });
});
