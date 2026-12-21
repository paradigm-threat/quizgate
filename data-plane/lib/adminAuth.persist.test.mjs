import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";

const authDir = mkdtempSync(join(tmpdir(), "qg-auth-"));
process.env.QUIZGATE_AUTH_DIR = authDir;

const {
  verifyOtp,
  sessionFromAuthHeader,
  persistSession,
  revokeSession,
  purgeExpiredAuth,
} = await import("./adminAuth.mjs");

function seedOtp(code = "123456") {
  const id = randomBytes(16).toString("hex");
  mkdirSync(join(authDir, "otp"), { recursive: true });
  writeFileSync(
    join(authDir, "otp", `${id}.json`),
    JSON.stringify({
      id,
      uuid: "ed873e38-5899-4b67-9df9-eca502570116",
      email_norm: "parent@example.com",
      code_hash: createHash("sha256").update(code).digest("hex"),
      expires_at_ms: Date.now() + 60_000,
      created_at_ms: Date.now(),
    }),
  );
  return id;
}

describe("admin persistent session", () => {
  after(() => {
    try {
      rmSync(authDir, { recursive: true, force: true });
    } catch {
      /* */
    }
  });

  it("remember=true issues session without wall-clock expiry", () => {
    const otpId = seedOtp("654321");
    const out = verifyOtp(otpId, "654321", { remember: true });
    assert.equal(out.ok, true);
    assert.equal(out.persistent, true);
    assert.equal(out.expires_in_s, null);
    const session = sessionFromAuthHeader("Bearer " + out.token);
    assert.ok(session);
    assert.equal(session.persistent, true);
    assert.equal(session.expires_at_ms, null);
  });

  it("persistSession upgrades a timed session", () => {
    const otpId = seedOtp("111222");
    const out = verifyOtp(otpId, "111222", { remember: false });
    assert.equal(out.ok, true);
    assert.equal(out.persistent, false);
    assert.ok(out.expires_in_s > 0);
    const up = persistSession("Bearer " + out.token);
    assert.equal(up.ok, true);
    assert.equal(up.persistent, true);
    const session = sessionFromAuthHeader("Bearer " + out.token);
    assert.equal(session.persistent, true);
    assert.equal(session.expires_at_ms, null);
  });

  it("purge skips persistent sessions; revoke deletes them", () => {
    const otpId = seedOtp("333444");
    const out = verifyOtp(otpId, "333444", { remember: true });
    purgeExpiredAuth();
    assert.ok(sessionFromAuthHeader("Bearer " + out.token));
    revokeSession("Bearer " + out.token);
    assert.equal(sessionFromAuthHeader("Bearer " + out.token), null);
  });
});
