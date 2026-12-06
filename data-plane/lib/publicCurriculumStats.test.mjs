import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  aggregatePublicStats,
  writePublicStats,
} from "./publicCurriculumStats.mjs";

describe("publicCurriculumStats", () => {
  it("sums by_question across uuids without leaking uuid keys", () => {
    const root = mkdtempSync(join(tmpdir(), "qg-pub-stats-"));
    try {
      const day = "2026-11-20";
      mkdirSync(join(root, day), { recursive: true });
      writeFileSync(
        join(root, day, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json"),
        JSON.stringify({
          curriculum_id: "first-access",
          by_question: { "fa.k.nf678": { shown: 2, correct: 1, wrong: 1, skipped: 0 } },
          by_format: { choice: { shown: 2, correct: 1, wrong: 1, skipped: 0 } },
        }),
      );
      writeFileSync(
        join(root, day, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json"),
        JSON.stringify({
          curriculum_id: "first-access",
          by_question: { "fa.k.nf678": { shown: 3, correct: 2, wrong: 0, skipped: 1 } },
          by_format: { equation: { shown: 3, correct: 2, wrong: 0, skipped: 1 } },
        }),
      );
      const stats = aggregatePublicStats({ root, days: 7 });
      assert.ok(stats["first-access"]);
      const q = stats["first-access"].by_question["fa.k.nf678"];
      assert.equal(q.shown, 5);
      assert.equal(q.correct, 3);
      assert.equal(q.wrong, 1);
      assert.equal(q.skipped, 1);
      const raw = JSON.stringify(stats);
      assert.equal(raw.includes("aaaaaaaa"), false);
      assert.equal(raw.includes("bbbbbbbb"), false);

      const outDir = join(root, "out");
      writePublicStats(outDir, stats);
      const file = JSON.parse(readFileSync(join(outDir, "first-access.json"), "utf8"));
      assert.equal(file.pack_id, "first-access");
      assert.equal(file.by_question["fa.k.nf678"].shown, 5);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
