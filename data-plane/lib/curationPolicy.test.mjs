import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseCurationFlag,
  sanitizeCurationRules,
  fleetMayProcessJob,
} from "./curationPolicy.mjs";
import {
  defaultPolicy,
  savePolicy,
  volunteerEligible,
  loadPolicy,
} from "./policyStore.mjs";

const UUID = "2fa33c7a-0c45-436c-8a2a-bf5d48328c12";
const root = mkdtempSync(join(tmpdir(), "qg-policy-"));

describe("curationPolicy", () => {
  before(() => {
    process.env.QUIZGATE_POLICY_DIR = join(root, "policy");
    process.env.QUIZGATE_USERS_ROOT = join(root, "users");
  });
  after(() => {
    rmSync(root, { recursive: true, force: true });
    delete process.env.QUIZGATE_POLICY_DIR;
    delete process.env.QUIZGATE_USERS_ROOT;
  });

  it("defaults community_open true but volunteer access off until consent", () => {
    const policy = defaultPolicy(UUID);
    assert.equal(policy.community_open, true);
    assert.equal(policy.community_consent, false);
    assert.equal(volunteerEligible(UUID), false);
  });

  it("rejects string booleans and sanitizes rules", () => {
    assert.equal(parseCurationFlag("false"), null);
    assert.equal(parseCurationFlag(false), false);
    assert.equal(sanitizeCurationRules("  keep mix  \n"), "keep mix");
    assert.equal(sanitizeCurationRules("a\u0000b"), "ab");
    assert.equal(sanitizeCurationRules("x".repeat(5000)).length, 4000);
  });

  it("requires sharing and consent before volunteer eligibility", () => {
    savePolicy(UUID, {
      sharing_enabled: true,
      community_consent: true,
      community_open: true,
      rules: "Focus on hard questions.",
    });
    assert.equal(volunteerEligible(UUID), true);
    savePolicy(UUID, { community_open: false });
    assert.equal(volunteerEligible(UUID), false);
    assert.equal(loadPolicy(UUID).rules, "Focus on hard questions.");
    savePolicy(UUID, { sharing_enabled: false });
    assert.equal(loadPolicy(UUID).community_consent, false);
    assert.equal(volunteerEligible(UUID), false);
  });

  it("lets parent-owned jobs through even when community is closed", () => {
    assert.equal(
      fleetMayProcessJob({ type: "admin_settings", user_uuid: UUID }),
      true,
    );
  });
});
