import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hashEmailForUuid } from "../lib/emailHash.mjs";

const ADMIN_ORIGIN = "https://admin.quizgate.app";
const SITE_ORIGIN = "https://quizgate.app";
const EMAIL = "parent@example.invalid";

test("Intake serves the parent login, device profile, and MCP over HTTP", { timeout: 12_000 }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "quizgate-intake-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const auth = join(root, "auth");
  const queue = join(root, "queue");
  const users = join(root, "tip");
  Object.assign(process.env, {
    HOME: root,
    QUIZGATE_ADMIN_ORIGIN: ADMIN_ORIGIN,
    QUIZGATE_AUTH_DIR: auth,
    QUIZGATE_BATCH_DIR: join(root, "batches"),
    QUIZGATE_CACHE_DIR: join(root, "media"),
    QUIZGATE_EMAIL_PEPPER: "intake-fixture",
    QUIZGATE_GATEWAY_URL: "",
    QUIZGATE_LEGACY_SYNC: "0",
    QUIZGATE_QUEUE_DIR: queue,
    QUIZGATE_SMTP_USER: "fixture@example.invalid",
    QUIZGATE_SMTP_PASS: "fixture",
    QUIZGATE_TIP_REMOTE: "",
    QUIZGATE_USERS_ROOT: users,
    QUIZGATE_POLICY_DIR: join(root, "policy"),
  });
  execFileSync("git", ["init", "-q", users]);

  const { createIntakeServer } = await import("./server.mjs");
  const { emptyProfile } = await import("../lib/userStore.mjs");
  const uuid = randomUUID();
  const other = randomUUID();
  const user = join(users, "users", uuid);
  const day = new Date().toISOString().slice(0, 10);
  const profile = emptyProfile(uuid);
  profile.admin = { ...profile.admin, human_enabled: true, email_hash: hashEmailForUuid(EMAIL, uuid) };
  const rollup = { day, today: { asked: 2, right: 1, wrong: 1 } };
  mkdirSync(join(user, "days"), { recursive: true });
  writeFileSync(join(user, "profile.json"), JSON.stringify(profile));
  writeFileSync(join(user, "days", `${day}.json`), JSON.stringify(rollup));

  let failDelivery = true;
  let releaseDelivery;
  let receiveCode;
  const allowDelivery = new Promise((resolve) => { releaseDelivery = resolve; });
  const deliveredCode = new Promise((resolve) => { receiveCode = resolve; });
  const server = createIntakeServer({
    sendOtp: async (recipient, code) => {
      assert.equal(recipient, EMAIL);
      if (failDelivery) throw new Error("fixture mail unavailable");
      receiveCode(code);
      await allowDelivery;
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, { method = "GET", origin = ADMIN_ORIGIN, body, token } = {}) =>
    fetch(base + path, {
      method,
      signal: t.signal,
      headers: {
        origin,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  const otpRequest = () => request("/v1/admin/otp", { method: "POST", body: { uuid, email: EMAIL } });
  const unavailable = await otpRequest();
  assert.equal(unavailable.status, 502);
  assert.equal((await unavailable.json()).error, "otp_delivery_failed");
  const otpDir = join(auth, "otp");
  assert.deepEqual(existsSync(otpDir) ? readdirSync(otpDir) : [], []);

  failDelivery = false;
  const pendingOtp = otpRequest();
  const code = await Promise.race([
    deliveredCode,
    pendingOtp.then(() => { throw new Error("OTP request completed before email delivery"); }),
  ]);
  try {
    const health = await request("/health", { origin: SITE_ORIGIN });
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("access-control-allow-origin"), SITE_ORIGIN);
    assert.equal(health.headers.get("vary"), "Origin");
    assert.equal((await health.json()).service, "quizgate-intake");
  } finally {
    releaseDelivery();
  }
  const otp = await pendingOtp;
  assert.equal(otp.status, 200);
  assert.equal(otp.headers.get("access-control-allow-origin"), ADMIN_ORIGIN);
  assert.equal(otp.headers.get("vary"), "Origin");
  const { otp_id } = await otp.json();

  const verify = () => request("/v1/admin/verify", { method: "POST", body: { otp_id, code } });
  const authenticated = await verify();
  assert.equal(authenticated.status, 200);
  const { token, user_uuid } = await authenticated.json();
  assert.equal(user_uuid, uuid);
  assert.equal((await verify()).status, 401);

  const deviceProfile = await request(`/v1/users/${uuid}/profile`);
  assert.equal(deviceProfile.status, 200);
  const deviceBody = await deviceProfile.json();
  assert.equal(deviceBody.curriculum_id, profile.curriculum_id);
  assert.equal(deviceBody.admin, undefined);
  assert.equal(JSON.stringify(deviceBody).includes("email_hash"), false);
  const legacySync = await request(`/v1/users/${uuid}/sync`, { method: "POST", body: {} });
  assert.equal(legacySync.status, 410);

  const statsPath = `/v1/admin/users/${uuid}/stats`;
  const stats = await request(statsPath, { token });
  assert.equal(stats.status, 200);
  assert.deepEqual((await stats.json()).days, [rollup]);
  assert.equal((await request(`/v1/admin/users/${other}/stats`, { token })).status, 403);

  const updated = await request(`/v1/admin/users/${uuid}/profile`, {
    method: "PATCH",
    token,
    body: { interval_ms: 2_700_000 },
  });
  assert.equal(updated.status, 202);
  const { job_id } = await updated.json();
  const job = JSON.parse(readFileSync(join(queue, "pending", `${job_id}.json`), "utf8"));
  assert.equal(job.user_uuid, uuid);
  assert.equal(job.type, "admin_settings");
  assert.equal(job.patch.interval_ms, 2_700_000);

  const sharingOn = await request(`/v1/users/${uuid}/remote`, {
    method: "POST",
    body: { ai_enabled: true },
  });
  assert.equal(sharingOn.status, 202);
  const deniedPolicy = await request(`/v1/admin/users/${other}/curation-policy`, { token });
  assert.equal(deniedPolicy.status, 403);
  const policyGet = await request(`/v1/admin/users/${uuid}/curation-policy`, { token });
  assert.equal(policyGet.status, 200);
  const policyBody = await policyGet.json();
  assert.equal(policyBody.community_open, true);
  assert.equal(policyBody.community_consent, false);
  assert.equal(policyBody.volunteer_eligible, false);
  const stringBool = await request(`/v1/admin/users/${uuid}/curation-policy`, {
    method: "PATCH",
    token,
    body: { community_open: "false" },
  });
  assert.equal(stringBool.status, 400);
  const saved = await request(`/v1/admin/users/${uuid}/curation-policy`, {
    method: "PATCH",
    token,
    body: {
      community_open: false,
      community_consent: true,
      rules: "Parents only.",
    },
  });
  assert.equal(saved.status, 200);
  const savedBody = await saved.json();
  assert.equal(savedBody.community_open, false);
  assert.equal(savedBody.rules, "Parents only.");
  assert.equal(savedBody.volunteer_eligible, false);
  const issued = await request(`/v1/admin/users/${uuid}/agent-token`, {
    method: "POST",
    token,
  });
  assert.equal(issued.status, 200);
  const issuedBody = await issued.json();
  assert.ok(String(issuedBody.token).startsWith("qgagt_"));
  const agentStats = await request(statsPath, { token: issuedBody.token });
  assert.equal(agentStats.status, 200);
  assert.equal((await request(`/v1/admin/users/${other}/stats`, { token: issuedBody.token })).status, 403);

  const preflight = await request("/mcp", { method: "OPTIONS", origin: SITE_ORIGIN });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), SITE_ORIGIN);
  assert.match(preflight.headers.get("access-control-allow-headers"), /x-ops-secret/);

  const mcp = await request("/mcp", {
    method: "POST",
    origin: SITE_ORIGIN,
    token,
    body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  assert.equal(mcp.status, 200);
  assert.equal(mcp.headers.get("access-control-allow-origin"), SITE_ORIGIN);
  assert.equal(mcp.headers.get("vary"), "Origin");
  assert.ok((await mcp.json()).result.tools.length > 0);

  assert.equal((await request("/v1/admin/session/logout", { method: "POST", token })).status, 200);
  assert.equal((await request(statsPath, { token })).status, 401);

  // A locally damaged tip record should affect only its request.
  const damagedProfile = join(users, "users", other, "profile.json");
  mkdirSync(join(users, "users", other));
  writeFileSync(damagedProfile, "{");
  const damaged = await request(`/v1/users/${other}/profile`);
  assert.equal(damaged.status, 500);
  assert.deepEqual(await damaged.json(), { error: "internal_error" });
  assert.equal((await request("/mcp?health=1")).status, 200);
});
