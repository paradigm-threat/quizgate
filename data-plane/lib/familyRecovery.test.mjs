import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { test } from "node:test";
import { hashEmailForUuid } from "./emailHash.mjs";
import { createFamilyRecovery } from "./familyRecovery.mjs";
import { createFamilyStore } from "./familyStore.mjs";
import { recoverySignatureNamespace } from "./parentSigning.mjs";

function fixture(t) {
  const db = createFamilyStore(":memory:", "fixture-secret-for-quizgate-account-recovery");
  t.after(() => db.close());
  const email = "parent@example.test";
  const uuid = randomUUID();
  const learner = db.claim(email, uuid, hashEmailForUuid(email, uuid));
  const messages = [];
  const revoked = [];
  const recovery = createFamilyRecovery({
    mail: async (message) => { messages.push(message); },
    revoke: (address) => revoked.push(address),
    signIn: (device, address, opts) => ({ device, address, opts }),
  });
  function call(action, body, authentication = { email, authenticatedAt: Date.now() }) {
    const authenticate = () => { if (!authentication) assert.fail("This action should not require a session"); return authentication; };
    return recovery(db, body === undefined ? "GET" : "POST", action, body || {}, "fixture", authenticate);
  }
  const latestLink = () => {
    const { hash } = new URL(messages.at(-1).text.match(/https:[^\s]+/)[0]);
    return Object.fromEntries(new URLSearchParams(hash.slice(1)));
  };
  return { db, email, uuid, learner, call, latestLink, messages, revoked };
}

test("a verified backup recovers an account without moving history or allowing replay", async (t) => {
  const f = fixture(t);
  const backup = "backup@example.test";
  assert.equal((await f.call("status")).backup_configured, false);
  await assert.rejects(f.call("enroll", { email: backup }, { email: f.email, authenticatedAt: 1 }), /fresh_signin_required/);
  await f.call("enroll", { email: backup });
  assert.equal((await f.call("status")).backup_configured, false);
  assert.equal(f.messages[0].to, backup);
  const { enroll } = f.latestLink();
  assert.equal((await f.call("finish", { purpose: "enroll", token: enroll }, null)).state, "backup_verified");
  await assert.rejects(f.call("finish", { purpose: "enroll", token: enroll }, null), /invalid_link/);
  assert.equal((await f.call("status")).backup_configured, true);

  await f.call("begin", { email: backup }, null);
  await tick();
  const { login } = f.latestLink();
  assert.equal(f.messages.at(-1).to, backup);
  const recovered = await f.call("finish", { purpose: "login", token: login }, null);
  assert.equal(recovered.device, f.uuid);
  assert.equal(recovered.address, f.email);
  assert.deepEqual(recovered.opts, { recoveryEmail: backup });
  assert.deepEqual(f.revoked, [f.email]);
  assert.equal(f.db.learnerDevices(f.db.account(f.email), f.learner)[0].retired_at, null);
  await assert.rejects(f.call("finish", { purpose: "login", token: login }, null), /invalid_link/);
  await assert.rejects(f.call("remove", { method: "email" },
    { email: f.email, authenticatedAt: Date.now(), recovered: true }), /fresh_signin_required/);
});

test("an OpenSSH key proves recovery possession without accepting a Git-namespace signature", async (t) => {
  const f = fixture(t);
  const dir = mkdtempSync(join(tmpdir(), "qg-recovery-sign-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = join(dir, "parent");
  const file = join(dir, "challenge");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key], { stdio: "pipe" });
  const publicKey = readFileSync(key + ".pub", "utf8").trim();
  await assert.rejects(f.call("signing-key", { public_key: "ssh-rsa something" }), /invalid_signing_key/);
  const status = await f.call("signing-key", { public_key: publicKey });
  assert.equal(status.public_key, publicKey.split(" ").slice(0, 2).join(" "));
  const requested = { email: f.email, recovery_email: "replacement@example.test" };
  const start = await f.call("begin-key", requested, null);
  assert.equal(start.namespace, recoverySignatureNamespace);
  writeFileSync(file, start.challenge);
  const sign = (namespace) => {
    rmSync(file + ".sig", { force: true });
    execFileSync("ssh-keygen", ["-Y", "sign", "-f", key, "-n", namespace, file], { stdio: "pipe" });
    return readFileSync(file + ".sig", "utf8");
  };
  await assert.rejects(f.call("prove-key", { token: start.token, signature: sign("git") }, null), /invalid_signature/);
  const proof = sign(recoverySignatureNamespace);
  await f.call("prove-key", { token: start.token, signature: proof }, null);
  await assert.rejects(f.call("prove-key", { token: start.token, signature: proof }, null), /invalid_link/);
  assert.equal(f.messages.at(-1).to, requested.recovery_email);
  const token = f.latestLink()["login-key"];
  const session = await f.call("finish", { purpose: "login-key", token }, null);
  assert.equal(session.device, f.uuid);
  assert.equal(session.opts.recoveryEmail, requested.recovery_email);
  assert.deepEqual(f.revoked, [f.email]);
});
