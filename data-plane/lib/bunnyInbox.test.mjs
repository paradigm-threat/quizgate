import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dayBatchInboxPath,
  bunnyConfig,
  bunnyConfigured,
  sha256Hex,
} from "./bunnyInbox.mjs";

describe("bunnyInbox", () => {
  it("builds prefixed inbox path", () => {
    const prev = process.env.QUIZGATE_BUNNY_PATH_PREFIX;
    process.env.QUIZGATE_BUNNY_PATH_PREFIX = "quizgate";
    try {
      const p = dayBatchInboxPath(
        "ed873e38-5899-4b67-9df9-eca502570116",
        "2026-11-28",
      );
      assert.equal(
        p,
        "quizgate/inbox/batch/ed873e38-5899-4b67-9df9-eca502570116/2026-11-28/day.json",
      );
    } finally {
      if (prev == null) delete process.env.QUIZGATE_BUNNY_PATH_PREFIX;
      else process.env.QUIZGATE_BUNNY_PATH_PREFIX = prev;
    }
  });

  it("rejects bad uuid/day", () => {
    assert.throws(() => dayBatchInboxPath("nope", "2026-11-28"), /invalid_uuid/);
    assert.throws(
      () => dayBatchInboxPath("ed873e38-5899-4b67-9df9-eca502570116", "../x"),
      /invalid_day/,
    );
  });

  it("bunnyConfigured follows API key", () => {
    const prev = process.env.BUNNY_STORAGE_API_KEY;
    delete process.env.BUNNY_STORAGE_API_KEY;
    assert.equal(bunnyConfigured(), false);
    process.env.BUNNY_STORAGE_API_KEY = "  ";
    assert.equal(bunnyConfigured(), false);
    process.env.BUNNY_STORAGE_API_KEY = "test-key";
    assert.equal(bunnyConfigured(), true);
    if (prev == null) delete process.env.BUNNY_STORAGE_API_KEY;
    else process.env.BUNNY_STORAGE_API_KEY = prev;
  });

  it("loads media-upload defaults", () => {
    const cfg = bunnyConfig();
    assert.ok(cfg.zone);
    assert.ok(cfg.cdn);
    assert.equal(typeof cfg.prefix, "string");
  });

  it("sha256Hex stable", () => {
    assert.equal(sha256Hex("abc").length, 64);
    assert.equal(sha256Hex("abc"), sha256Hex(Buffer.from("abc")));
  });
});
