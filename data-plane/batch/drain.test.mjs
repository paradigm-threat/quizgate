import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { enqueue } from "../lib/queue.mjs";
import { loadProfile, emptyProfile, SERVICE_ID, SERVICE_EMAIL } from "../lib/userStore.mjs";
import { drainOnce, drainOnceForUuid, scoreReadiness } from "./drain.mjs";

describe("batch drain", () => {
  it("scoreReadiness score is accuracy_pct on accuracy_basis, never right/asked", () => {
    // Live device 2fa33c7a: 159 asked, 78 solved, 142 wrong taps, no per-question counters.
    const taps = scoreReadiness(
      { asked: 159, right: 78, wrong: 142, skipped: 10 },
      null,
      {},
      {},
    );
    assert.equal(taps.accuracy_basis, "right_over_taps");
    assert.equal(taps.level_up.observed.accuracy_pct, 35);
    assert.equal(taps.accuracy_pct, 35);
    assert.equal(taps.score, 0.35);
    assert.notEqual(taps.score, 78 / 159);
    // Per-question basis: score follows first_try / (first_try + missed).
    const perQ = scoreReadiness(
      { asked: 40, right: 36, wrong: 30, skipped: 0, first_try: 30, missed: 10 },
      null,
      {},
      {},
    );
    assert.equal(perQ.accuracy_basis, "first_try_per_question");
    assert.equal(perQ.score, 0.75);
    assert.equal(perQ.score_basis, "first_try_per_question");
  });

  it("scoreReadiness uses pack connections and never invents a removed pack", () => {
    const missing = scoreReadiness(
      { asked: 40, right: 40, wrong: 0, skipped: 0 },
      [],
      { curriculum_level: 1, mix_curriculum_ids: "" },
      { curriculum_id: "first-access" },
    );
    assert.equal(missing.pack_mastery, "unknown");
    assert.equal(missing.mix_add, null);
    assert.equal(missing.next_curriculum_id, null);
    assert.notEqual(missing.next_curriculum_id, "basic-math-advanced");

    const add = scoreReadiness(
      { asked: 20, right: 19, wrong: 1, skipped: 0 },
      [],
      { curriculum_level: 1, mix_curriculum_ids: "" },
      {
        curriculum_id: "first-access",
        by_curriculum: {
          "first-access": { shown: 20, correct: 19, wrong: 1, skipped: 0 },
        },
      },
    );
    assert.equal(add.mix_add, "basic-math");
    assert.equal(add.next_curriculum_id, "basic-math");

    const only = scoreReadiness(
      { asked: 20, right: 20, wrong: 0, skipped: 0 },
      [],
      { curriculum_level: 3, mix_curriculum_ids: "" },
      {
        curriculum_id: "basic-math",
        by_curriculum: {
          "basic-math": { shown: 20, correct: 20, wrong: 0, skipped: 0 },
        },
      },
    );
    assert.equal(only.mix_add, "math-upper");
    assert.equal(only.next_curriculum_id, "math-upper");
    assert.notEqual(only.next_curriculum_id, "basic-math-advanced");
    assert.deepEqual(only.mix_remove, []);
    assert.equal(only.next_level, null);
  });

  it("progress_sync proposes readiness without tip commit (Bunny gather path)", async () => {
    const users = mkdtempSync(join(tmpdir(), "qg-u-"));
    const queue = mkdtempSync(join(tmpdir(), "qg-q-"));
    process.env.QUIZGATE_USERS_ROOT = users;
    process.env.QUIZGATE_QUEUE_DIR = queue;
    delete process.env.QUIZGATE_BATCH_APPLY_TIP;
    const uuid = "ed873e38-5899-4b67-9df9-eca502570116";
    try {
      enqueue({
        type: "progress_sync",
        user_uuid: uuid,
        payload: {
          today: { asked: 40, right: 38, wrong: 2, skipped: 0 },
          recent_quiz: [
            JSON.stringify({ type: "correct", question_id: "m1", ts: Date.now() }),
          ],
          curriculum_id: "basic-math",
          interval_ms: 1_800_000,
          jitter_ms: 900_000,
          payload_ref: "quizgate/inbox/batch/" + uuid + "/2026-11-28/day.json",
          storage: "bunny",
        },
      });
      const out = await drainOnce(4);
      assert.ok(out.drained >= 1);
      assert.equal(out.results[0].result.tip_commit, false);
      assert.equal(out.results[0].result.done_empty, true);
      assert.ok(out.results[0].result.proposal);
      assert.equal(out.results[0].result.proposal.standing_changed, true);
      assert.equal(out.results[0].result.proposal.curriculum_id, "basic-math");
      assert.ok(out.results[0].result.readiness.score >= 0);
      assert.equal(out.results[0].result.storage, "bunny");
      // No tip profile until intentional SI / APPLY_TIP.
      assert.equal(loadProfile(uuid), null);
      const userDir = join(users, "users", uuid);
      assert.equal(existsSync(join(userDir, "profile.json")), false);
      assert.equal(existsSync(join(userDir, "days.jsonl")), false);
      assert.equal(existsSync(join(userDir, "events.jsonl")), false);
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_QUEUE_DIR;
      rmSync(users, { recursive: true, force: true });
      rmSync(queue, { recursive: true, force: true });
    }
  });

  it("QUIZGATE_BATCH_APPLY_TIP=1 tip-commits standing change", async () => {
    const users = mkdtempSync(join(tmpdir(), "qg-u-"));
    const queue = mkdtempSync(join(tmpdir(), "qg-q-"));
    process.env.QUIZGATE_USERS_ROOT = users;
    process.env.QUIZGATE_QUEUE_DIR = queue;
    process.env.QUIZGATE_BATCH_APPLY_TIP = "1";
    const uuid = "ed873e38-5899-4b67-9df9-eca502570116";
    try {
      enqueue({
        type: "progress_sync",
        user_uuid: uuid,
        payload: {
          today: { asked: 40, right: 38, wrong: 2, skipped: 0 },
          curriculum_id: "basic-math",
          interval_ms: 1_800_000,
          jitter_ms: 900_000,
        },
      });
      const out = await drainOnce(4);
      assert.equal(out.results[0].result.tip_commit, true);
      const profile = loadProfile(uuid);
      assert.ok(profile);
      assert.equal(profile.curriculum_id, "basic-math");
      assert.ok((profile.content_hints || []).some((h) => String(h).startsWith("consider_level:")));
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_QUEUE_DIR;
      delete process.env.QUIZGATE_BATCH_APPLY_TIP;
      rmSync(users, { recursive: true, force: true });
      rmSync(queue, { recursive: true, force: true });
    }
  });

  it("done_empty when tip exists and no standing change", async () => {
    const users = mkdtempSync(join(tmpdir(), "qg-u-"));
    const queue = mkdtempSync(join(tmpdir(), "qg-q-"));
    process.env.QUIZGATE_USERS_ROOT = users;
    process.env.QUIZGATE_QUEUE_DIR = queue;
    delete process.env.QUIZGATE_BATCH_APPLY_TIP;
    const uuid = "851f35c3-2432-4e44-81cd-84050a403e50";
    try {
      execFileSync("git", ["init", "-b", "users"], { cwd: users });
      mkdirSync(join(users, "users", uuid), { recursive: true });
      const seed = emptyProfile(uuid);
      seed.settings.curriculum_level = 0;
      seed.settings.interval_ms = 2_700_000;
      seed.settings.jitter_ms = 900_000;
      writeFileSync(
        join(users, "users", uuid, "profile.json"),
        JSON.stringify(seed, null, 2) + "\n",
      );
      execFileSync("git", ["add", "-A"], { cwd: users });
      execFileSync(
        "git",
        [
          "-c", `user.name=${SERVICE_ID}`,
          "-c", `user.email=${SERVICE_EMAIL}`,
          "commit", "-m", "seed",
        ],
        { cwd: users },
      );
      const headBefore = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: users,
        encoding: "utf8",
      }).trim();
      enqueue({
        type: "progress_sync",
        user_uuid: uuid,
        payload: {
          today: { asked: 32, right: 7, wrong: 8, skipped: 3 },
          curriculum_id: "basic-math",
        },
      });
      const out = await drainOnce(4);
      assert.equal(out.results[0].result.done_empty, true);
      assert.equal(out.results[0].result.tip_commit, false);
      const headAfter = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: users,
        encoding: "utf8",
      }).trim();
      assert.equal(headAfter, headBefore);
      assert.equal(loadProfile(uuid).settings.curriculum_level, 0);
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_QUEUE_DIR;
      rmSync(users, { recursive: true, force: true });
      rmSync(queue, { recursive: true, force: true });
    }
  });

  it("intake_gather does not tip-commit", async () => {
    const users = mkdtempSync(join(tmpdir(), "qg-u-"));
    const queue = mkdtempSync(join(tmpdir(), "qg-q-"));
    process.env.QUIZGATE_USERS_ROOT = users;
    process.env.QUIZGATE_QUEUE_DIR = queue;
    const uuid = "ed873e38-5899-4b67-9df9-eca502570116";
    try {
      enqueue({
        type: "intake_gather",
        user_uuid: uuid,
        payload: { day: "2026-11-28", storage: "bunny", payload_ref: "x" },
      });
      const out = await drainOnce(4);
      assert.equal(out.results[0].result.tip_commit, false);
      assert.equal(out.results[0].result.done_empty, true);
      assert.equal(loadProfile(uuid), null);
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_QUEUE_DIR;
      rmSync(users, { recursive: true, force: true });
      rmSync(queue, { recursive: true, force: true });
    }
  });

  it("fleet drain skips community jobs when the parent requires self-curation", async () => {
    const users = mkdtempSync(join(tmpdir(), "qg-u-"));
    const queue = mkdtempSync(join(tmpdir(), "qg-q-"));
    process.env.QUIZGATE_USERS_ROOT = users;
    process.env.QUIZGATE_QUEUE_DIR = queue;
    const uuid = "2fa33c7a-0c45-436c-8a2a-bf5d48328c12";
    try {
      mkdirSync(join(users, "users", uuid), { recursive: true });
      const seed = emptyProfile(uuid);
      writeFileSync(
        join(users, "users", uuid, "profile.json"),
        JSON.stringify(seed, null, 2) + "\n",
      );
      const policyDir = mkdtempSync(join(tmpdir(), "qg-p-"));
      process.env.QUIZGATE_POLICY_DIR = policyDir;
      const { savePolicy } = await import("../lib/policyStore.mjs");
      savePolicy(uuid, {
        sharing_enabled: true,
        community_consent: true,
        community_open: false,
      });
      const job = enqueue({
        type: "progress_sync",
        user_uuid: uuid,
        payload: { today: { asked: 4, right: 3, wrong: 1, skipped: 0 } },
      });
      const fleet = await drainOnce(8);
      assert.equal(fleet.drained, 0);
      assert.equal(existsSync(join(queue, "pending", `${job.id}.json`)), true);
      const mine = await drainOnceForUuid(uuid, 8);
      assert.equal(mine.drained, 1);
      assert.equal(existsSync(join(queue, "pending", `${job.id}.json`)), false);
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_QUEUE_DIR;
      delete process.env.QUIZGATE_POLICY_DIR;
      rmSync(users, { recursive: true, force: true });
      rmSync(queue, { recursive: true, force: true });
    }
  });
});
