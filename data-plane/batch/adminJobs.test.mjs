import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enqueue } from "../lib/queue.mjs";
import { loadProfile } from "../lib/userStore.mjs";
import { drainOnce } from "./drain.mjs";
import { hashEmailForUuid } from "../lib/emailHash.mjs";

describe("admin jobs", () => {
  it("remote_register + admin_settings", async () => {
    const users = mkdtempSync(join(tmpdir(), "qg-u-"));
    const queue = mkdtempSync(join(tmpdir(), "qg-q-"));
    process.env.QUIZGATE_USERS_ROOT = users;
    process.env.QUIZGATE_QUEUE_DIR = queue;
    process.env.QUIZGATE_EMAIL_PEPPER = "test-pepper";
    const uuid = "ed873e38-5899-4b67-9df9-eca502570116";
    try {
      const email_hash = hashEmailForUuid("parent@example.com", uuid);
      enqueue({
        type: "remote_register",
        user_uuid: uuid,
        ai_enabled: true,
        human_enabled: true,
        email_hash,
        // Without SMTP in tests, welcome_email should report smtp_not_configured
        // (or skip). Tip must never store notify_email.
        notify_email: "parent@example.com",
      });
      const drained = await drainOnce(4);
      let p = loadProfile(uuid);
      assert.equal(p.admin.human_enabled, true);
      assert.equal(p.admin.email_hash, email_hash);
      assert.equal(p.admin.notify_email, undefined);
      const reg = drained.results.find((r) => r.ok && r.result?.admin);
      assert.ok(reg);
      assert.ok(reg.result.welcome_email);
      // Local/CI may or may not have smtp.env — either path is fine.
      if (reg.result.welcome_email.ok) {
        assert.ok(reg.result.welcome_email.messageId);
      } else {
        assert.equal(reg.result.welcome_email.error, "smtp_not_configured");
      }

      enqueue({
        type: "admin_settings",
        user_uuid: uuid,
        actor: "human_admin",
        patch: {
          curriculum_id: "basic-math",
          interval_ms: 2_700_000,
          jitter_ms: 900_000,
          time_earn_cap_minutes: 90,
          stats_day_barrier_hour: 6,
        },
      });
      await drainOnce(4);
      p = loadProfile(uuid);
      assert.equal(p.curriculum_id, "basic-math");
      assert.equal(p.settings.interval_ms, 2_700_000);
      assert.equal(p.settings.time_earn_cap_minutes, 90);
      assert.equal(p.settings.stats_day_barrier_hour, 6);

      enqueue({
        type: "admin_settings",
        user_uuid: uuid,
        actor: "human_admin",
        patch: {
          level_up_min_accuracy_pct: 80,
          level_up_min_correct: 8,
          level_up_max_skip_pct: 20,
          curriculum_level: 0,
          mix_curriculum_ids: "basic-math,visual-count",
          mix_ask_pct: 15,
          mix_weights: "basic-math:8, visual-count:7,bad,x:500",
          auto_level_up: true,
          pack_levels: { "basic-math": 0 },
          hint_mode: "always",
          hint_delay_ms: 2500,
          hint_pulse_ms: 400,
          hint_period_ms: 3500,
          hint_strong_after_ms: 10000,
          hint_blocks_after_ms: 15000,
          hint_blocks_enabled: false,
          wrongChoiceLockMs: 50,
        },
      });
      await drainOnce(4);
      p = loadProfile(uuid);
      assert.equal(p.settings.level_up_min_accuracy_pct, 80);
      assert.equal(p.settings.level_up_min_correct, 8);
      assert.equal(p.settings.level_up_max_skip_pct, 20);
      assert.equal(p.settings.curriculum_level, 0);
      assert.equal(p.settings.mix_curriculum_ids, "basic-math,visual-count");
      assert.equal(p.settings.mix_ask_pct, 15);
      assert.equal(p.settings.mix_weights, "basic-math:8,visual-count:7,x:100");
      assert.equal(p.settings.auto_level_up, true);
      assert.equal(p.settings.pack_levels["basic-math"], 0);
      assert.equal(p.settings.hint_mode, "always");
      assert.equal(p.settings.hint_delay_ms, 2500);
      assert.equal(p.settings.hint_pulse_ms, 400);
      assert.equal(p.settings.hint_period_ms, 3500);
      assert.equal(p.settings.hint_strong_after_ms, 10000);
      assert.equal(p.settings.hint_blocks_after_ms, 15000);
      assert.equal(p.settings.hint_blocks_enabled, false);
      assert.equal(p.settings.wrongChoiceLockMs, 200);

      // Blank / omitted fields must not wipe prior overrides or invent defaults on tip.
      enqueue({
        type: "admin_settings",
        user_uuid: uuid,
        actor: "human_admin",
        patch: { curriculum_id: "basic-math" },
      });
      await drainOnce(4);
      p = loadProfile(uuid);
      assert.equal(p.settings.time_earn_cap_minutes, 90);
      assert.equal(p.settings.stats_day_barrier_hour, 6);

      assert.equal(p.settings.time_earn_cap_minutes, 90);
    } finally {
      delete process.env.QUIZGATE_USERS_ROOT;
      delete process.env.QUIZGATE_QUEUE_DIR;
      rmSync(users, { recursive: true, force: true });
      rmSync(queue, { recursive: true, force: true });
    }
  });
});
