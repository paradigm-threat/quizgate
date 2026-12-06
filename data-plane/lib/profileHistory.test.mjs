import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  emptyProfile,
  commitUserFiles,
  SERVICE_ID,
} from "./userStore.mjs";
import { listProfileHistory } from "./profileHistory.mjs";
import { formatCommitMessage, diffProfileSummary } from "./profileDiff.mjs";

describe("profileHistory", () => {
  it("lists tip commits with changes and no secrets", () => {
    const dir = mkdtempSync(join(tmpdir(), "qg-hist-"));
    process.env.QUIZGATE_USERS_ROOT = dir;
    const uuid = "ed873e38-5899-4b67-9df9-eca502570116";
    try {
      const p1 = emptyProfile(uuid);
      p1.admin = { ai_enabled: false, human_enabled: false, email_hash: "abc" };
      commitUserFiles(
        uuid,
        { "profile.json": JSON.stringify(p1, null, 2) + "\n" },
        "batch: remote_register " + uuid,
        SERVICE_ID,
      );
      const p2 = JSON.parse(JSON.stringify(p1));
      p2.curriculum_id = "first-access";
      p2.settings.curriculum_level = 1;
      p2.admin.email_hash = "def";
      p2.admin.ai_enabled = true;
      p2.updated_at_ms = Date.now();
      const changes = diffProfileSummary(p1, p2);
      commitUserFiles(
        uuid,
        { "profile.json": JSON.stringify(p2, null, 2) + "\n" },
        formatCommitMessage(`batch: admin_settings ${uuid}`, changes),
        SERVICE_ID,
      );

      const hist = listProfileHistory(uuid, 10);
      assert.equal(hist.user_uuid, uuid);
      assert.ok(hist.commits.length >= 2);
      const top = hist.commits[0];
      assert.ok(top.sha);
      assert.ok(top.subject.includes("admin_settings"));
      assert.ok(top.changes.some((c) => c.includes("curriculum_id")));
      assert.ok(top.changes.some((c) => c.includes("curriculum_level")));
      const blob = JSON.stringify(hist);
      assert.ok(!blob.includes("email_hash"));
      assert.ok(!blob.includes('"abc"'));
      assert.ok(!blob.includes('"def"'));
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
