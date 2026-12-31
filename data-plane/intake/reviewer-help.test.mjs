import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import test from "node:test";
import { createIntakeServer } from "./server.mjs";
import { createCurriculumReview } from "../lib/curriculumReview.mjs";
import { createHelpRoom } from "../lib/helpRoom.mjs";

const ORIGIN = "https://quizgate.app";
const owner = "owner-secret-only-for-this-synthetic-test";
const sha256 = "a".repeat(64);
const seed = { pack: "example", version: 1, sha256, scope: "practice", level: 0, decision: "signed-off" };

async function serve(review, help, run) {
  const server = createIntakeServer({ review, help });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const request = async (path, { token, body, site = ORIGIN } = {}) => {
      const headers = { Origin: site };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body) headers["Content-Type"] = "application/json";
      const res = await fetch(origin + path, { method: body ? "POST" : "GET", headers,
        body: body ? JSON.stringify(body) : undefined });
      return [res.status, await res.json()];
    };
    await run(request);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("private mail intake, owner-only approval, repeat reviews, public projection and revoke", async () => {
  const root = mkdtempSync(join(tmpdir(), "quizgate-review-"));
  try {
    const spool = join(root, "requests");
    mkdirSync(spool, { mode: 0o700 });
    const packs = join(root, "packs");
    mkdirSync(packs);
    writeFileSync(join(packs, "example-v1-asks.json"), JSON.stringify({ pack_id: "example", pack_version: 1,
      content_sha256: sha256, asks: [{ question_id: "example-1", level: 0 }] }));
    const deliver = (recipient, from, id) => spawnSync("python3", ["scripts/reviewer-mail.py", recipient, spool], {
      input: `From: ${from}\r\nTo: ignored@example.test\r\nSubject: Review request\r\nMessage-ID: <${id}@example.test>\r\n\r\nPrivate application body\r\n`,
      encoding: "utf8",
    }).status;
    assert.equal(deliver("other@quizgate.app", "adult@example.test", "1"), 67);
    assert.equal(deliver("reviews@quizgate.app", "adult@example.test", "1"), 0);
    assert.equal(deliver("reviews@quizgate.app", "adult@example.test", "1"), 0);
    assert.equal(deliver("reviews@quizgate.app", "second@example.test", "2"), 0);
    assert.equal(readdirSync(spool).length, 2);
    const review = createCurriculumReview({ dir: root, catalogDir: root, ownerToken: owner, mailReady: true });
    await serve(review, undefined, async (request) => {
      const route = (p, opts) => request(`/v1/review/${p}`, opts);
      assert.deepEqual(await route("versions?pack=example"), [200, { versions: [1] }]);
      assert.deepEqual(await route("status"), [200, { applicationEmail: "reviews@quizgate.app" }]);
      assert.equal((await route("requests"))[0], 401);
      assert.equal((await route("requests", { token: "parent-bearer" }))[0], 403);
      const [, { requests }] = await route("requests", { token: owner });
      assert.equal(requests.length, 2);
      const applicants = Object.fromEntries(requests.map((row) => [row.from, row]));
      const approve = (id, displayName, identityVerified = true) => route("requests/decision", {
        token: owner, body: { id, decision: "approved", displayName, identityVerified },
      });
      const first = applicants["adult@example.test"].id;
      assert.equal((await approve(first, "Reviewer A", false))[0], 400);
      const [approved, { credential }] = await approve(first, "Reviewer A");
      assert.equal(approved, 200);
      assert.equal((await route("requests", { token: credential }))[0], 403);
      assert.equal((await route("requests/decision", { token: credential, body: { id: first, decision: "revoked" } }))[0], 403);
      assert.equal((await route("entries", { token: credential, body: { ...seed, sha256: "b".repeat(64) } }))[0], 409);
      const [created, { review: entry }] = await route("entries", { token: credential, body: seed });
      assert.equal(created, 201);
      assert.equal((await route("entries", { token: credential, body: seed }))[0], 201);
      const [, { credential: second }] = await approve(applicants["second@example.test"].id, "Reviewer B");
      assert.equal((await route("entries", { token: second, body: seed }))[0], 201);
      assert.equal((await route("entries", { token: second, body: { ...seed, decision: "withdrawn", supersedes: entry.id } }))[0], 400);
      assert.equal((await route("entries", { token: credential, body: { ...seed, decision: "withdrawn", supersedes: entry.id } }))[0], 201);
      const [, publicData] = await route("history?pack=example&version=1");
      assert.equal(publicData.reviews.length, 4);
      assert.deepEqual([...new Set(publicData.reviews.map((r) => r.reviewer))], ["Reviewer A", "Reviewer B"]);
      assert(!JSON.stringify(publicData).match(/example\.test|Private application|tokenHash|credential/));
      assert.equal((await route("requests/decision", { token: owner, body: { id: first, decision: "revoked" } }))[0], 200);
      assert.equal((await route("entries", { token: credential, body: seed }))[0], 403);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("web chat gates guest posting while keeping the transcript public", async () => {
  const sent = [];
  const irc = {
    opped: true, moderated: true, ready: true, start() {}, stop() {}, status() { return { ready: this.ready }; },
    post(text, callback) { sent.push(text); callback({ ok: true }); },
  };
  const help = createHelpRoom({ env: { QUIZGATE_HELP_ENABLED: "1" }, irc });
  await serve(undefined, help, async (request) => {
    const route = (p, opts) => request(`/v1/help/${p}`, opts);
    assert.equal((await route("messages"))[0], 200);
    assert.equal((await route("messages", { body: { text: "Hello" } }))[0], 401);
    assert.equal((await route("attest", { body: { adult: false } }))[0], 400);
    assert.equal((await route("attest", { site: "https://elsewhere.example", body: { adult: true } }))[0], 403);
    const [created, { token }] = await route("attest", { body: { adult: true } });
    assert.equal(created, 201);
    assert.equal((await route("messages", { token, site: "https://www.quizgate.app", body: { text: "Hello" } }))[0], 401);
    assert.equal((await route("messages", { token, body: { text: "adult@example.test" } }))[0], 400);
    assert.equal((await route("messages", { token, body: { text: "Hello" } }))[0], 201);
    assert.equal(sent.length, 1);
    const [, { messages }] = await route("messages");
    assert.equal(messages[0].text, "Hello");
    assert(!JSON.stringify(messages).includes(token));
    irc.opped = false;
    assert.equal((await route("messages", { token, body: { text: "Hello again" } }))[0], 503);
  });
});
