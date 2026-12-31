import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hashEmailForUuid } from "../lib/emailHash.mjs";

test("a verified parent can replace a legacy device through HTTP without disclosing retired history", { timeout: 12_000 }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "quizgate-family-http-"));
  const tip = join(root, "tip");
  Object.assign(process.env, {
    HOME: root,
    QUIZGATE_USERS_ROOT: tip,
    QUIZGATE_TIP_REMOTE: "",
    QUIZGATE_GATEWAY_URL: "",
    QUIZGATE_AUTH_DIR: join(root, "auth"),
    QUIZGATE_CACHE_DIR: join(root, "cache"),
    QUIZGATE_BATCH_DIR: join(root, "batches"),
    QUIZGATE_QUEUE_DIR: join(root, "queue"),
    QUIZGATE_FAMILY_DB: join(root, "private", "family.sqlite"),
    QUIZGATE_FAMILY_SECRET: "fixture-secret-only-for-family-http-tests",
    QUIZGATE_TRANSFER_STAFF_TOKEN: "fixture-token-for-transfer-staff-only",
    QUIZGATE_EMAIL_PEPPER: "family-http-fixture",
    QUIZGATE_SMTP_USER: "fixture@example.invalid",
    QUIZGATE_SMTP_PASS: "fixture",
  });
  execFileSync("git", ["init", "-q", tip]);
  const { createIntakeServer } = await import("./server.mjs");
  const { createFamilyRoutes } = await import("../lib/familyRoutes.mjs");
  const { familyStore } = await import("../lib/familyStore.mjs");
  const uuid = randomUUID(), replacement = randomUUID();
  const email = "parent@example.invalid";
  const day = new Date().toISOString().slice(0, 10);
  const old = join(tip, "users", uuid);
  mkdirSync(join(old, "days"), { recursive: true });
  writeFileSync(join(old, "profile.json"), JSON.stringify({ admin: { human_enabled: true, email_hash: hashEmailForUuid(email, uuid) } }));
  const oldDay = join(old, "days", day + ".json");
  writeFileSync(oldDay, JSON.stringify({ day, today: { asked: 3 } }));

  let signInCode, transferLink, delivered = 0;
  const server = createIntakeServer({
    sendOtp: async (recipient, code) => { assert.equal(recipient, email); signInCode = code; delivered++; },
    family: createFamilyRoutes({
      approvalMail: async (recipient, url) => { assert.equal(recipient, email); transferLink = url; },
      welcome: async (recipient, message) => { assert.equal(recipient, email); assert.equal(message.uuid, replacement); },
    }),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    familyStore().close();
    rmSync(root, { recursive: true, force: true });
  });
  const req = async (path, body, secret) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin: "https://admin.quizgate.app", "content-type": "application/json",
        ...(secret ? { authorization: "Bearer " + secret } : {}),
      },
      body: JSON.stringify(body), signal: t.signal,
    });
    return { status: response.status, body: await response.json() };
  };
  const { body: otp } = await req("/admin/otp", { uuid, email });
  const { body: login } = await req("/admin/verify", { otp_id: otp.otp_id, code: signInCode });
  assert.ok(login.token);
  const { body: claim } = await req("/family/claim", {}, login.token);
  assert.ok(claim.learner_id);
  const { body: known } = await req("/admin/otp", { email });
  const { body: unknown } = await req("/admin/otp", { email: "unknown@example.invalid" });
  assert.deepEqual(Object.keys(known).sort(), Object.keys(unknown).sort());
  assert.equal((await req("/admin/verify", { otp_id: unknown.otp_id, code: signInCode })).status, 401);
  while (delivered < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  const { body: emailLogin } = await req("/admin/verify", { otp_id: known.otp_id, code: signInCode });
  assert.ok(emailLogin.token);

  const deviceSecret = randomBytes(32).toString("hex");
  const pairCode = randomBytes(12).toString("hex");
  assert.equal((await req("/family/device/pair", { uuid: replacement, code: pairCode }, deviceSecret)).status, 201);
  const { body: tx } = await req("/family/transfer/request", { code: pairCode, previous: uuid }, emailLogin.token);
  assert.ok(tx.id);
  const approval = new URL(transferLink).hash.slice(1);
  assert.equal((await req("/family/transfer/review-link", { token: approval })).body.state, "waiting_for_parent");
  assert.equal((await req("/family/device/status", undefined, deviceSecret)).body.state, "pending");
  assert.equal((await req("/family/transfer/approve-link", { token: approval })).body.state, "complete");
  assert.equal((await req(`/users/${uuid}/days`)).status, 403);
  assert.equal((await req(`/users/${replacement}/profile`)).status, 403);
  assert.equal((await req(`/users/${replacement}/profile`, undefined, deviceSecret)).status, 200);
  assert.equal((await req("/family/device/stats", { days: [{ day, today: { asked: 4 } }] }, deviceSecret)).status, 200);
  writeFileSync(oldDay, JSON.stringify({ day, today: { asked: 90 } }));
  const { body: timeline } = await req(`/family/learners/${claim.learner_id}/progress`, {}, emailLogin.token);
  assert.equal(timeline.days[0].counts.asked, 7);
  assert.equal((await req(`/admin/users/${uuid}/stats`, undefined, deviceSecret)).status, 401);

  async function mcp(method, params, token) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/mcp`, {
      method: "POST", headers: {
        "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: t.signal,
    });
    return response.json();
  }
  const list = async (token) => (await mcp("tools/list", {}, token)).result.tools.map(({ name }) => name);
  assert.deepEqual(await list(), ["submit_feedback"]);
  const staff = process.env.QUIZGATE_TRANSFER_STAFF_TOKEN;
  assert.deepEqual(await list(staff), ["prepare_tablet_move", "tablet_move_status"]);
  assert.ok((await list(emailLogin.token)).includes("prepare_tablet_move"));
  const attempt = await mcp("tools/call", { name: "my_stats" }, staff);
  assert.equal(attempt.error.message, "unknown_tool");
  const noApproval = await mcp("tools/call", { name: "approve_tablet_move", arguments: { token: approval } }, emailLogin.token);
  assert.equal(noApproval.error.message, "unknown_tool");
});
