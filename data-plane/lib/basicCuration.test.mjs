import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PACK_GRAPH,
  analyzeBasicCuration,
  buildNanoPrompt,
  formatBasicReport,
  masteryPass,
  nanoFactsFromReport,
} from "../../site/admin/basicCuration.js";

function statsFixture({ active, mix, days, window, level = 1 }) {
  return {
    profile: {
      curriculum_id: active,
      settings: { curriculum_level: level, mix_curriculum_ids: mix || "" },
    },
    window,
    days,
  };
}

describe("basic curation analysis", () => {
  it("keeps missing rates unknown rather than zero", () => {
    const report = analyzeBasicCuration({
      stats: statsFixture({ active: "first-access", days: [] }),
      graph: DEFAULT_PACK_GRAPH,
    });
    assert.equal(report.today, null);
    assert.equal(report.window, null);
    assert.equal(report.bump, "unknown");
    assert.match(formatBasicReport(report), /unknown/);
  });

  it("recommends a level bump when soft gates pass", () => {
    const report = analyzeBasicCuration({
      stats: statsFixture({
        active: "basic-math",
        level: 1,
        window: { asked: 10, right: 8, wrong: 2, skipped: 0 },
        days: [{ today: { asked: 10, right: 8, wrong: 2, skipped: 0 } }],
      }),
    });
    assert.equal(report.nextLevel, 2);
    assert.equal(report.bump, "recommend level 2");
  });

  it("uses the configured skip cap for level changes while keeping pack mastery separate", () => {
    const stats = statsFixture({
      active: "basic-math",
      window: { asked: 10, right: 8, wrong: 0, skipped: 2, first_try: 8, missed: 0 },
    });
    stats.profile.settings.level_up_max_skip_pct = 10;
    assert.equal(analyzeBasicCuration({ stats }).nextLevel, null);
    stats.profile.settings.level_up_max_skip_pct = 20;
    assert.equal(analyzeBasicCuration({ stats }).nextLevel, 2);
  });

  it("does not bump when accuracy is below the soft gate", () => {
    const report = analyzeBasicCuration({
      stats: statsFixture({
        active: "basic-math",
        level: 1,
        window: { asked: 10, right: 5, wrong: 5, skipped: 0 },
        days: [{ today: { asked: 10, right: 5, wrong: 5, skipped: 0 } }],
      }),
    });
    assert.equal(report.nextLevel, null);
    assert.equal(report.bump, "no bump");
  });

  it("adds the connected next pack only above 90% with enough samples", () => {
    const pass = {
      "first-access": { shown: 20, correct: 19, wrong: 1, skipped: 0 },
    };
    const fail = {
      "first-access": { shown: 20, correct: 18, wrong: 2, skipped: 0 },
    };
    const add = analyzeBasicCuration({
      stats: statsFixture({
        active: "first-access",
        days: [{ today: { asked: 20, right: 19, wrong: 1, skipped: 0 }, by_curriculum: pass }],
        window: { asked: 20, right: 19, wrong: 1, skipped: 0 },
      }),
      graph: DEFAULT_PACK_GRAPH,
    });
    assert.equal(add.mixAdd, "basic-math");
    const no = analyzeBasicCuration({
      stats: statsFixture({
        active: "first-access",
        days: [{ today: { asked: 20, right: 18, wrong: 2, skipped: 0 }, by_curriculum: fail }],
        window: { asked: 20, right: 18, wrong: 2, skipped: 0 },
      }),
      graph: DEFAULT_PACK_GRAPH,
    });
    assert.equal(no.mixAdd, null);
    assert.equal(masteryPass({ asked: 20, right: 18, wrong: 2, skipped: 0 }), false);
  });

  it("does not infer pack mastery when by_curriculum is missing", () => {
    const report = analyzeBasicCuration({
      stats: statsFixture({
        active: "first-access",
        days: [{ today: { asked: 40, right: 40, wrong: 0, skipped: 0 } }],
        window: { asked: 40, right: 40, wrong: 0, skipped: 0 },
      }),
    });
    assert.equal(report.packMastery, "unknown");
    assert.equal(report.mixAdd, null);
    assert.equal(report.curriculum, "pack-level mastery is unknown");
  });

  it("removes a mastered mix pack and never removes the last remaining curriculum", () => {
    const masteredMix = analyzeBasicCuration({
      stats: statsFixture({
        active: "first-access",
        mix: "basic-math",
        days: [
          {
            today: { asked: 30, right: 29, wrong: 1, skipped: 0 },
            by_curriculum: {
              "first-access": { shown: 20, correct: 19, wrong: 1, skipped: 0 },
              "basic-math": { shown: 10, correct: 10, wrong: 0, skipped: 0 },
            },
          },
        ],
        window: { asked: 30, right: 29, wrong: 1, skipped: 0 },
      }),
    });
    assert.deepEqual(masteredMix.mixRemove, ["basic-math"]);

    const onlyActive = analyzeBasicCuration({
      stats: statsFixture({
        active: "basic-math",
        mix: "",
        days: [
          {
            today: { asked: 20, right: 20, wrong: 0, skipped: 0 },
            by_curriculum: {
              "basic-math": { shown: 20, correct: 20, wrong: 0, skipped: 0 },
            },
          },
        ],
        window: { asked: 20, right: 20, wrong: 0, skipped: 0 },
      }),
    });
    assert.deepEqual(onlyActive.mixRemove, []);
    assert.equal(onlyActive.mixAdd, "math-upper");
    assert.equal(onlyActive.curriculum, "recommend add mix math-upper");
    assert.deepEqual(onlyActive.remaining, ["basic-math"]);
  });

  it("picks the newest stats day even when days are unsorted", () => {
    const report = analyzeBasicCuration({
      stats: {
        profile: { curriculum_id: "basic-math", settings: { curriculum_level: 1 } },
        days: [
          { day: "2026-12-18", today: { asked: 3, right: 1, wrong: 2, skipped: 0 } },
          { day: "2026-12-17", today: { asked: 9, right: 9, wrong: 0, skipped: 0 } },
        ],
      },
    });
    assert.equal(report.today.asked, 3);
    assert.equal(report.window.asked, 12);
  });

  it("builds a Nano prompt from scripted facts only", () => {
    const report = analyzeBasicCuration({
      stats: statsFixture({
        active: "basic-math",
        days: [{ today: { asked: 6, right: 6, wrong: 0, skipped: 0 } }],
        window: { asked: 6, right: 6, wrong: 0, skipped: 0 },
      }),
    });
    const facts = nanoFactsFromReport(report);
    const prompt = buildNanoPrompt("advanced curation", facts);
    assert.match(prompt, /Do not invent numbers/);
    assert.match(prompt, /Do not apply settings/);
    assert.equal(prompt.includes("Bearer"), false);
    assert.equal(JSON.stringify(facts).includes("uuid"), false);
  });
});
