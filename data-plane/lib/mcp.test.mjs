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
process.env.QUIZGATE_CACHE_DIR = cacheDir;
process.env.QUIZGATE_OPS_SECRET = "test-ops-secret-xyz";
delete process.env.BUNNY_STORAGE_API_KEY;
delete process.env.QUIZGATE_BATCH_APPLY_TIP;
delete process.env.QUIZGATE_PUBLISH_REMOTES;

mkdirSync(join(authDir, "sessions"), { recursive: true });
mkdirSync(join(queueDir, "pending"), { recursive: true });
mkdirSync(join(usersRoot, "users"), { recursive: true });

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

  it("tools/list rejects missing auth with WWW-Authenticate", async () => {
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      {},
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
      "my_day_batch",
      "my_pending",
      "curate_mine",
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
