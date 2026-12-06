import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { diffProfileSummary, formatCommitMessage } from "./profileDiff.mjs";

describe("profileDiff", () => {
  it("summarizes safe keys and omits email_hash", () => {
    const before = {
      curriculum_id: "basic-math",
      settings: { curriculum_level: 0, mix_ask_pct: 50 },
      admin: { email_hash: null, ai_enabled: false, human_enabled: false },
    };
    const after = {
      curriculum_id: "first-access",
      settings: { curriculum_level: 1, mix_ask_pct: 15 },
      admin: { email_hash: "secret2", ai_enabled: true, human_enabled: true },
    };
    const lines = diffProfileSummary(before, after);
    assert.ok(lines.some((l) => l.includes("curriculum_id:")));
    assert.ok(lines.some((l) => l.includes("settings.curriculum_level:")));
    assert.ok(lines.some((l) => l.includes("admin.ai_enabled:")));
    assert.ok(lines.some((l) => l.includes("admin.has_email:")));
    assert.ok(!lines.some((l) => /email_hash|secret/.test(l)));
  });

  it("formatCommitMessage adds changelog body", () => {
    const msg = formatCommitMessage("batch: admin_settings u", [
      "curriculum_level: 0 → 1",
    ]);
    assert.match(msg, /^batch: admin_settings u\n\n- curriculum_level: 0 → 1$/);
  });
});
