import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { callTool, unwrapToolResult, gatewayConfigured } from "./tipGateway.mjs";

const UUID = "ed873e38-5899-4b67-9df9-eca502570116";

describe("tipGateway", () => {
  it("unwraps structuredContent and surfaces rate_limited", () => {
    assert.deepEqual(unwrapToolResult({ result: { structuredContent: { ok: 1 } } }), { ok: 1 });
    try {
      unwrapToolResult({
        result: {
          isError: true,
          content: [{ type: "text", text: "rate limited" }],
          structuredContent: { error: "rate_limited", retry_after_secs: 99 },
        },
      });
      assert.fail("should throw");
    } catch (e) {
      assert.equal(e.rateLimited, true);
      assert.equal(e.data.retry_after_secs, 99);
    }
  });

  it("callTool sends JSON-RPC with bearer + X-Relay-User", async () => {
    let seen;
    const fetchImpl = async (url, init) => {
      seen = { url, init };
      return { status: 200, text: async () => JSON.stringify({ result: { structuredContent: { found: true } } }) };
    };
    const out = await callTool("get_user", { user: UUID, kind: "analysis" }, {
      url: "https://gw.test/api/mcp/quizgate-users",
      token: "admin",
      user: UUID,
      fetchImpl,
    });
    assert.equal(out.found, true);
    assert.equal(seen.init.headers.authorization, "Bearer admin");
    assert.equal(seen.init.headers["x-relay-user"], UUID);
    assert.equal(JSON.parse(seen.init.body).params.name, "get_user");
  });

  it("commitUserFiles routes profile.json through admin_put_profile in gateway mode", async () => {
    const calls = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        calls.push({ auth: req.headers.authorization, user: req.headers["x-relay-user"], rpc: JSON.parse(body) });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError: false, structuredContent: { commit: "abc" } } }));
      });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const dir = mkdtempSync(join(tmpdir(), "qg-gw-"));
    process.env.QUIZGATE_USERS_ROOT = dir;
    process.env.QUIZGATE_GATEWAY_URL = `http://127.0.0.1:${server.address().port}/api/mcp/quizgate-users`;
    process.env.QUIZGATE_GATEWAY_ADMIN_TOKEN = "admin-secret";
    try {
      assert.equal(gatewayConfigured(), true);
      // The sync call blocks its thread, so run it in a child that talks to this live server.
      const script = `
        import { commitUserFiles, SERVICE_ID } from ${JSON.stringify(new URL("./userStore.mjs", import.meta.url).href)};
        const ok = commitUserFiles(${JSON.stringify(UUID)}, { "profile.json": JSON.stringify({ user_uuid: ${JSON.stringify(UUID)}, settings: { interval_ms: 1 } }) + "\\n" }, "m", SERVICE_ID);
        console.log(JSON.stringify({ ok }));
      `;
      const child = await new Promise((resolve) => {
        const p = spawn(process.execPath, ["--input-type=module", "-e", script], { env: process.env });
        let out = "";
        let err = "";
        p.stdout.on("data", (c) => (out += c));
        p.stderr.on("data", (c) => (err += c));
        p.on("close", (code) => resolve({ code, out, err }));
      });
      assert.equal(child.code, 0, child.err);
      assert.equal(JSON.parse(child.out.trim()).ok, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].rpc.params.name, "admin_put_profile");
      assert.equal(calls[0].auth, "Bearer admin-secret");
      assert.equal(calls[0].user, UUID);
      assert.equal(calls[0].rpc.params.arguments.profile.settings.interval_ms, 1);
      // Mirror only: nothing was git-committed locally.
      const log = execFileSync("git", ["log", "--format=%s"], { cwd: dir, encoding: "utf8" }).trim();
      assert.equal(log, "chore: init quizgate-users", "no local commit for the profile write");
      assert.ok(readFileSync(join(dir, "users", UUID, "profile.json"), "utf8").includes("interval_ms"));
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_GATEWAY_URL;
      delete process.env.QUIZGATE_GATEWAY_ADMIN_TOKEN;
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
