import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  evaluateLevelUp,
  DEFAULT_MIN_ACCURACY_PCT,
  DEFAULT_MIN_CORRECT,
  DEFAULT_MAX_SKIP_PCT,
} from "./levelUpPolicy.mjs";

describe("levelUpPolicy", () => {
  it("defaults and eligible path", () => {
    assert.equal(DEFAULT_MIN_ACCURACY_PCT, 75);
    assert.equal(DEFAULT_MIN_CORRECT, 5);
    assert.equal(DEFAULT_MAX_SKIP_PCT, -1);
    const e = evaluateLevelUp({ asked: 10, right: 8, wrong: 2, skipped: 1 });
    assert.equal(e.eligible, true);
    assert.equal(e.thresholds.skip_rule, "skipped_le_answered");
  });

  it("sim student 9/1/5 eligible under answered skip rule", () => {
    const e = evaluateLevelUp({ asked: 15, right: 9, wrong: 1, skipped: 5 });
    assert.equal(e.eligible, true);
  });

  it("blocks when skips exceed answered", () => {
    const e = evaluateLevelUp({ asked: 15, right: 5, wrong: 0, skipped: 10 });
    assert.equal(e.eligible, false);
    assert.ok(e.reasons.includes("skips_exceed_answered"));
  });

  it("fails accuracy / min correct", () => {
    assert.equal(evaluateLevelUp({ asked: 10, right: 5, wrong: 5, skipped: 0 }).eligible, false);
    assert.equal(evaluateLevelUp({ asked: 4, right: 4, wrong: 0, skipped: 0 }).eligible, false);
  });

  it("admin pct override", () => {
    const e = evaluateLevelUp(
      { asked: 10, right: 8, wrong: 0, skipped: 4 },
      { level_up_max_skip_pct: 25 },
    );
    assert.equal(e.eligible, false);
    assert.equal(e.thresholds.skip_rule, "max_skip_pct_of_asked");
  });

  it("per-question basis: retries on one ask count once", () => {
    // 12 asks solved, 9 first try, 3 retried with 7 wrong taps total.
    const q = evaluateLevelUp({ asked: 12, right: 12, wrong: 7, skipped: 0, first_try: 9, missed: 3 });
    assert.equal(q.accuracy_basis, "first_try_per_question");
    assert.equal(q.observed.accuracy_pct, 75);
    assert.equal(q.eligible, true);
    assert.equal(q.observed.solved, 12);
    assert.equal(q.observed.wrong_taps, 7);
    // Same day on the legacy per-tap basis (no counters) is 12/19 = 63% and blocks.
    const legacy = evaluateLevelUp({ asked: 12, right: 12, wrong: 7, skipped: 0 });
    assert.equal(legacy.accuracy_basis, "right_over_taps");
    assert.equal(legacy.observed.accuracy_pct, 63);
    assert.equal(legacy.eligible, false);
    // Deprecated aliases stay.
    assert.equal(q.observed.right, 12);
    assert.equal(q.observed.wrong, 7);
  });

  it("max_skip_pct is null (not -1) under the default skip rule", () => {
    const e = evaluateLevelUp({ asked: 10, right: 8, wrong: 2, skipped: 1 });
    assert.equal(e.thresholds.max_skip_pct, null);
    assert.equal(e.thresholds.skip_rule, "skipped_le_answered");
    const o = evaluateLevelUp({ asked: 10, right: 8, wrong: 0, skipped: 1 }, { level_up_max_skip_pct: 25 });
    assert.equal(o.thresholds.max_skip_pct, 25);
  });
});

describe("levelUpPolicy golden fixture (shared with Java + relay-gateway)", () => {
  const path = fileURLToPath(new URL("../fixtures/level_up_golden.json", import.meta.url));
  const golden = JSON.parse(readFileSync(path, "utf8"));
  for (const c of golden.cases) {
    it(c.name, () => {
      const got = evaluateLevelUp(c.counts, c.settings || {});
      assert.equal(got.eligible, c.expect.eligible);
      assert.equal(got.accuracy_basis, c.expect.accuracy_basis);
      assert.equal(got.observed.accuracy_pct, c.expect.accuracy_pct);
      assert.deepEqual(got.reasons, c.expect.reasons);
    });
  }
});
