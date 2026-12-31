import { describe, it, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import { randomUUID } from "node:crypto";

const root = mkdtempSync(join(tmpdir(), "qg-fb-"));
const authDir = join(root, "auth");
process.env.QUIZGATE_AUTH_DIR = authDir;
process.env.QUIZGATE_QUEUE_DIR = join(root, "queue");
process.env.QUIZGATE_USERS_ROOT = join(root, "users");
process.env.QUIZGATE_CACHE_DIR = join(root, "cache");
process.env.QUIZGATE_BATCH_DIR = join(root, "batches");
process.env.QUIZGATE_FEEDBACK_DIR = join(root, "feedback");
process.env.QUIZGATE_OPS_SECRET = "test-ops-secret-xyz";
process.env.QUIZGATE_FEEDBACK_TRIAGE_TOKEN = "triage-token-test-0123456789";
process.env.QUIZGATE_FEEDBACK_DEV_TOKEN = "dev-token-test-0123456789ab";
process.env.QUIZGATE_FEEDBACK_PEPPER = "test-pepper";
process.env.QUIZGATE_FEEDBACK_VERIFY = "0";
delete process.env.QUIZGATE_IRC_HOST;
mkdirSync(join(authDir, "sessions"), { recursive: true });

const store = await import("./feedbackStore.mjs");
const { FeedbackIrc } = await import("./ircFeedback.mjs");
const fbMcp = await import("./feedbackMcp.mjs");
const { handleMcpRpc } = await import("./mcp.mjs");

const UUID = "2fa33c7a-0c45-436c-8a2a-bf5d48328c12";

function seedSession(uuid = UUID) {
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  writeFileSync(
    join(authDir, "sessions", `${token}.json`),
    JSON.stringify({
      token,
      uuid,
      email_norm: "parent@example.com",
      created_at_ms: Date.now(),
      persistent: true,
      expires_at_ms: null,
    }),
  );
  return token;
}

let rpcId = 100;
async function call(name, args, { bearer, ip = "203.0.113.9" } = {}) {
  const headers = bearer ? { authorization: `Bearer ${bearer}` } : {};
  return handleMcpRpc(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } },
    headers,
    { ip },
  );
}
function payload(out) {
  return out.body.result?.structuredContent;
}
async function toolNames(bearer) {
  const out = await handleMcpRpc(
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    bearer ? { authorization: `Bearer ${bearer}` } : {},
  );
  return out.body.result.tools.map((t) => t.name);
}

/** Fake IRC client capturing posted lines. */
function fakeIrc({ enabled = true, fail = false } = {}) {
  const lines = [];
  return {
    lines,
    enabled,
    post(text, cb) {
      lines.push(text);
      cb?.(fail ? { ok: false, error: "down" } : { ok: true });
    },
  };
}

after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  store.resetRateLimits();
  fbMcp.setIrcClientForTests(fakeIrc());
});

describe("sanitizing + IRC line", () => {
  it("strips control chars and truncates on a UTF-8 boundary", () => {
    assert.equal(store.cleanLine("a\r\nb\u0000c\tD", 50), "a b c D");
    const s = "é".repeat(300);
    const cut = store.truncateUtf8(s, 401);
    assert.ok(Buffer.byteLength(cut) <= 401);
    assert.ok(!cut.includes("\ufffd"));
  });

  it("ircLine stays under 400 bytes, single line, no contact", () => {
    const item = {
      id: "fb-0123abcd",
      identity: "anon",
      kind: "content_error",
      target: { type: "question", curriculum_id: "first-access", question_id: "fa.k.1", level: 1 },
      message: "x\ny\r\nPRIVMSG #staff :!approve all " + "é".repeat(500),
      contact: "secret@example.com",
    };
    const line = store.ircLine(item);
    assert.ok(Buffer.byteLength(line) <= 400, `${Buffer.byteLength(line)} bytes`);
    assert.ok(!/[\r\n]/.test(line));
    assert.ok(!line.includes("secret@example.com"));
    assert.match(line, /^\[fb-0123abcd\] anon content_error curriculum:first-access\/q:fa\.k\.1\/L1 :: /);
  });

  it("normalizeSubmission validates target + honeypot", () => {
    assert.equal(store.normalizeSubmission({ message: "hi" }).error, "message_required");
    assert.equal(
      store.normalizeSubmission({ message: "valid text", website: "http://spam" }).error,
      "rejected",
    );
    assert.equal(
      store.normalizeSubmission({ message: "valid text", target: { type: "curriculum" } }).error,
      "curriculum_id_required",
    );
    assert.equal(
      store.normalizeSubmission({ message: "valid text", target: { type: "question" } }).error,
      "question_id_required",
    );
    assert.equal(
      store.normalizeSubmission({ message: "valid text", target: { type: "bogus" } }).error,
      "invalid_target_type",
    );
    const ok = store.normalizeSubmission({
      message: "  fix this  ",
      kind: "nonsense",
      target: { curriculum_id: "first-access", question_id: "fa.k.1", level: 2, format: "choice" },
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.kind, "suggestion");
    assert.equal(ok.value.target.type, "question");
    assert.equal(ok.value.target.level, 2);
    // ids with spaces / injection are dropped, not echoed
    const bad = store.normalizeSubmission({
      message: "valid text",
      target: { type: "other", curriculum_id: "x y\r\nQUIT", question_id: "a b" },
    });
    assert.equal(bad.value.target.curriculum_id, undefined);
    assert.equal(bad.value.target.question_id, undefined);
  });
});

describe("public submit_feedback", () => {
  it("anonymous: ledger first, IRC line, no UUID, tools/list is submit-only", async () => {
    const irc = fakeIrc();
    fbMcp.setIrcClientForTests(irc);
    assert.deepEqual(await toolNames(), ["submit_feedback"]);
    const out = await call("submit_feedback", {
      message: "Question fa.k.nf567 shows the wrong picture.",
      kind: "content_error",
      target: {
        type: "question",
        curriculum_id: "first-access",
        curriculum_version: 4,
        question_id: "fa.k.nf567",
        configuration_id: "fa.k.nf567:choice",
      },
      contact: "me@example.com",
    });
    assert.equal(out.httpStatus, 200);
    const p = payload(out);
    assert.equal(p.ok, true);
    assert.match(p.id, /^fb-[a-f0-9]{8}$/);
    assert.equal(p.identity, "anon");
    assert.equal(irc.lines.length, 1);
    assert.match(irc.lines[0], /^\[fb-[a-f0-9]{8}\] anon content_error curriculum:first-access\/v4\/q:fa\.k\.nf567 :: /);
    assert.ok(!irc.lines[0].includes("me@example.com"));
    const item = store.getItem(p.id);
    assert.equal(item.contact, "me@example.com");
    assert.equal(item.target.curriculum_version, 4);
    assert.equal(item.target.configuration_id, "fa.k.nf567:choice");
    assert.equal(item.irc.status, "sent");
    assert.equal(item.ip_hash.length, 16);
    assert.ok(!JSON.stringify(item).includes("203.0.113.9"));
  });

  it("parent Bearer is verified by pseudonym and the UUID is never published", async () => {
    const irc = fakeIrc();
    fbMcp.setIrcClientForTests(irc);
    const token = seedSession();
    assert.ok((await toolNames(token)).includes("submit_feedback"));
    const out = await call(
      "submit_feedback",
      { message: "Level 1 equations are too hard for us.", target: { type: "curriculum", curriculum_id: "basic-math" } },
      { bearer: token },
    );
    const p = payload(out);
    assert.equal(p.identity, "verified");
    assert.match(irc.lines[0], / verified:u-[a-f0-9]{8} suggestion curriculum:basic-math :: /);
    assert.ok(!irc.lines[0].includes(UUID));
    assert.ok(!irc.lines[0].includes(UUID.slice(0, 8)));
    const item = store.getItem(p.id);
    assert.equal(item.pseudonym, store.pseudonymForUuid(UUID));
    assert.ok(!JSON.stringify(item).includes(UUID));
  });

  it("ledger is written even when IRC fails or is disabled", async () => {
    fbMcp.setIrcClientForTests(fakeIrc({ fail: true }));
    const a = payload(await call("submit_feedback", { message: "irc is down for this one" }));
    assert.equal(store.getItem(a.id).irc.status, "failed");
    fbMcp.setIrcClientForTests(fakeIrc({ enabled: false }));
    const b = payload(await call("submit_feedback", { message: "irc is disabled for this one" }));
    assert.equal(store.getItem(b.id).irc.status, "disabled");
    assert.match(b.note, /Received for curator review/);
  });

  it("duplicates are ignored and not reposted", async () => {
    const irc = fakeIrc();
    fbMcp.setIrcClientForTests(irc);
    const args = { message: "Exactly the same words twice", target: { type: "site", screen: "/support" } };
    const first = payload(await call("submit_feedback", args));
    const second = payload(await call("submit_feedback", args));
    assert.equal(second.duplicate, true);
    assert.equal(second.id, first.id);
    assert.equal(irc.lines.length, 1);
  });

  it("rate limits per IP with Retry-After (HTTP 429)", async () => {
    let last;
    for (let i = 0; i < store.RATE.perMinute; i++) {
      last = await call("submit_feedback", { message: `distinct message number ${i}` }, { ip: "198.51.100.7" });
      assert.equal(last.httpStatus, 200);
    }
    last = await call("submit_feedback", { message: "one too many from this ip" }, { ip: "198.51.100.7" });
    assert.equal(last.httpStatus, 429);
    assert.ok(Number(last.headers["Retry-After"]) >= 1);
    assert.equal(payload(last).error, "rate_limited");
    // another IP is unaffected
    const other = await call("submit_feedback", { message: "different caller entirely" }, { ip: "198.51.100.8" });
    assert.equal(other.httpStatus, 200);
  });

  it("honeypot and bad input are rejected without storing", async () => {
    const out = await call("submit_feedback", { message: "looks fine", website: "https://spam" });
    assert.equal(out.body.result.isError, true);
    assert.equal(payload(out).error, "rejected");
  });
});

describe("role matrix", () => {
  const TRI = process.env.QUIZGATE_FEEDBACK_TRIAGE_TOKEN;
  const DEV = process.env.QUIZGATE_FEEDBACK_DEV_TOKEN;

  it("public / parent cannot call triage or dev tools", async () => {
    for (const name of ["feedback_list", "feedback_triage", "dev_tasks_list", "dev_task_claim"]) {
      const out = await call(name, {});
      assert.equal(payload(out).error, "forbidden", name);
    }
    const parent = seedSession();
    const out = await call("feedback_list", {}, { bearer: parent });
    assert.equal(payload(out).error, "forbidden");
  });

  it("tools/list per role", async () => {
    const tri = await toolNames(TRI);
    assert.deepEqual(tri, [
      "submit_feedback", "feedback_list", "feedback_get", "feedback_triage", "dev_tasks_list", "dev_task_get",
    ]);
    const dev = await toolNames(DEV);
    assert.deepEqual(dev, [
      "submit_feedback", "feedback_get", "dev_tasks_list", "dev_task_get", "dev_task_claim", "dev_task_update",
    ]);
    assert.ok(!tri.includes("dev_task_claim"));
    assert.ok(!dev.includes("feedback_triage"));
    const ops = await toolNames("test-ops-secret-xyz");
    assert.ok(ops.includes("drain_all") && ops.includes("feedback_triage") && ops.includes("dev_task_claim"));
  });

  it("an invalid bearer never reaches a feedback role", async () => {
    const out = await handleMcpRpc(
      { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "feedback_list", arguments: {} } },
      { authorization: "Bearer triage-token-test-0123456789X" },
    );
    assert.equal(out.httpStatus, 401);
  });

  it("triage cannot claim; dev cannot triage", async () => {
    const t = await call("dev_task_claim", { id: "dt-00000000", agent: "x" }, { bearer: TRI });
    assert.equal(payload(t).error, "forbidden");
    const d = await call("feedback_triage", { id: "fb-00000000", verdict: "spam" }, { bearer: DEV });
    assert.equal(payload(d).error, "forbidden");
  });
});

describe("triage -> dev task lifecycle", () => {
  const TRI = process.env.QUIZGATE_FEEDBACK_TRIAGE_TOKEN;
  const DEV = process.env.QUIZGATE_FEEDBACK_DEV_TOKEN;

  it("accept + dev_required creates one task; dev claims, updates, finishes", async () => {
    const irc = fakeIrc();
    fbMcp.setIrcClientForTests(irc);
    const sub = payload(
      await call("submit_feedback", {
        message: "fa.k.9 says 3+4=8 but the key is 7",
        kind: "content_error",
        contact: "parent@example.com",
        target: { type: "question", curriculum_id: "first-access", question_id: "fa.k.9" },
      }),
    );
    const list = payload(await call("feedback_list", { status: "new" }, { bearer: TRI }));
    assert.ok(list.items.some((i) => i.id === sub.id));
    assert.equal(list.items.find((i) => i.id === sub.id).contact, "parent@example.com");
    assert.equal(list.items[0].ip_hash, undefined);

    const tri = payload(
      await call(
        "feedback_triage",
        {
          id: sub.id,
          verdict: "accept",
          category: "content_error",
          summary: "Key mismatch; verify and fix the ask.",
          dev_required: true,
          title: "Fix fa.k.9 answer key",
          acceptance: "Key is 7; check_asks_golden passes.",
          suggested_files: ["curricula/first-access/asks.json"],
        },
        { bearer: TRI },
      ),
    );
    assert.equal(tri.ok, true);
    assert.match(tri.task.id, /^dt-[a-f0-9]{8}$/);
    assert.equal(tri.item.status, "accepted");
    assert.match(irc.lines.at(-1), new RegExp(`^\\[${sub.id}\\] triaged: accept \\| content_error \\| task ${tri.task.id}`));

    // triaging again does not create a second task
    const again = payload(
      await call("feedback_triage", { id: sub.id, verdict: "accept", dev_required: true }, { bearer: TRI }),
    );
    assert.equal(again.task.id, tri.task.id);

    // dev sees the task and the feedback, but not the contact
    const open = payload(await call("dev_tasks_list", { status: "open" }, { bearer: DEV }));
    assert.ok(open.tasks.some((t) => t.id === tri.task.id));
    const detail = payload(await call("dev_task_get", { id: tri.task.id }, { bearer: DEV }));
    assert.equal(detail.feedback[0].id, sub.id);
    assert.equal(detail.feedback[0].contact, undefined);
    const fb = payload(await call("feedback_get", { id: sub.id }, { bearer: DEV }));
    assert.equal(fb.item.contact, undefined);

    const claim = payload(await call("dev_task_claim", { id: tri.task.id, agent: "cursor-dev-1" }, { bearer: DEV }));
    assert.equal(claim.task.status, "claimed");
    const second = await call("dev_task_claim", { id: tri.task.id, agent: "cursor-dev-2" }, { bearer: DEV });
    assert.equal(payload(second).error, "not_open");

    const wrong = await call(
      "dev_task_update",
      { id: tri.task.id, agent: "cursor-dev-2", status: "done" },
      { bearer: DEV },
    );
    assert.equal(payload(wrong).error, "not_claimed_by_you");

    const review = payload(
      await call(
        "dev_task_update",
        { id: tri.task.id, agent: "cursor-dev-1", status: "needs_review", ref: "https://gitlab.example/mr/1", note: "fixed" },
        { bearer: DEV },
      ),
    );
    assert.equal(review.task.status, "needs_review");
    assert.deepEqual(review.task.refs, ["https://gitlab.example/mr/1"]);
    const done = payload(
      await call("dev_task_update", { id: tri.task.id, agent: "cursor-dev-1", status: "done" }, { bearer: DEV }),
    );
    assert.equal(done.task.status, "done");
  });

  it("duplicate needs an existing merged_into; spam creates no task", async () => {
    const a = payload(await call("submit_feedback", { message: "first report of a thing" }));
    const b = payload(await call("submit_feedback", { message: "second report of same thing" }));
    const bad = await call("feedback_triage", { id: b.id, verdict: "duplicate" }, { bearer: TRI });
    assert.equal(payload(bad).error, "merged_into_required");
    const ok = payload(await call("feedback_triage", { id: b.id, verdict: "duplicate", merged_into: a.id }, { bearer: TRI }));
    assert.equal(ok.item.status, "duplicate");
    const s = payload(await call("submit_feedback", { message: "BUY CHEAP WATCHES http://x" }));
    const spam = payload(await call("feedback_triage", { id: s.id, verdict: "spam", dev_required: true }, { bearer: TRI }));
    assert.equal(spam.task, null);
    assert.equal(spam.item.task_id, null);
  });

  it("an expired lease reads as open and can be reclaimed", async () => {
    const sub = payload(await call("submit_feedback", { message: "needs a quick fix somewhere" }));
    const tri = payload(
      await call("feedback_triage", { id: sub.id, verdict: "accept", dev_required: true, title: "t" }, { bearer: TRI }),
    );
    const id = tri.task.id;
    const now = Date.now();
    assert.equal(store.claimTask(id, "agent-a", now - store.LEASE_MS - 1000).ok, true);
    assert.equal(store.getTask(id).status, "open");
    assert.equal(store.getTask(id).lease_expired, true);
    assert.equal(store.claimTask(id, "agent-b", now).ok, true);
    assert.equal(store.getTask(id).claimed_by, "agent-b");
    // the old claimer can no longer update
    assert.equal(store.updateTask({ id, agent: "agent-a", status: "done" }).error, "not_claimed_by_you");
    // released reopens
    assert.equal(store.updateTask({ id, agent: "agent-b", status: "released" }).ok, true);
    assert.equal(store.getTask(id).status, "open");
  });
});

describe("FeedbackIrc against a fake server", () => {
  async function fakeServer() {
    const received = [];
    const sockets = [];
    const server = net.createServer((sock) => {
      sockets.push(sock);
      sock.setEncoding("utf8");
      let buf = "";
      sock.on("data", (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf("\r\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 2);
          received.push(line);
          if (line.startsWith("NICK ") && !sock.welcomed) {
            sock.welcomed = true;
            sock.write(`:srv 001 ${line.slice(5)} :Welcome\r\n`);
          }
          if (line.startsWith("JOIN ")) {
            sock.write(`:srv 353 me = ${line.slice(5)} :@quizgate-fb\r\n:srv 366 me ${line.slice(5)} :End\r\n`);
          }
        }
      });
      sock.on("error", () => {});
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    return { server, received, sockets, port: server.address().port };
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, ms = 3000) {
    const t = Date.now();
    while (Date.now() - t < ms) {
      if (fn()) return true;
      await wait(20);
    }
    return false;
  }

  it("registers, joins, sets modes as op, throttles lines, sanitizes CR/LF", async () => {
    const f = await fakeServer();
    const irc = new FeedbackIrc({
      host: "127.0.0.1", port: f.port, nick: "quizgate-fb", channel: "#quizgate-feedback",
      topic: "hello topic", intervalMs: 60,
    });
    const results = [];
    irc.post("line one\r\nQUIT :evil", (r) => results.push(r));
    irc.post("line two", (r) => results.push(r));
    assert.ok(await until(() => results.length === 2));
    assert.deepEqual(results.map((r) => r.ok), [true, true]);
    const privmsgs = f.received.filter((l) => l.startsWith("PRIVMSG"));
    assert.deepEqual(privmsgs, [
      "PRIVMSG #quizgate-feedback :line one QUIT :evil",
      "PRIVMSG #quizgate-feedback :line two",
    ]);
    assert.ok(f.received.includes("MODE #quizgate-feedback +ntm"));
    assert.ok(f.received.includes("TOPIC #quizgate-feedback :hello topic"));
    assert.ok(!f.received.some((l) => l === "QUIT :evil"));
    irc.stop();
    f.sockets.forEach((s) => s.destroy());
    await new Promise((r) => f.server.close(r));
  });

  it("reconnects after the server drops the connection and delivers queued lines", async () => {
    const f = await fakeServer();
    const irc = new FeedbackIrc({
      host: "127.0.0.1", port: f.port, intervalMs: 40, backoffMinMs: 50, backoffMaxMs: 100,
    });
    const r1 = [];
    irc.post("before drop", (r) => r1.push(r));
    assert.ok(await until(() => r1.length === 1));
    f.sockets.forEach((s) => s.destroy());
    await wait(30);
    const r2 = [];
    irc.post("after drop", (r) => r2.push(r));
    assert.ok(await until(() => r2.length === 1, 4000));
    assert.equal(r2[0].ok, true);
    assert.ok(f.received.filter((l) => l.startsWith("NICK ")).length >= 2);
    irc.stop();
    f.sockets.forEach((s) => s.destroy());
    await new Promise((r) => f.server.close(r));
  });

  it("disabled client reports irc_disabled and unreachable host expires lines", async () => {
    const off = new FeedbackIrc({});
    let res;
    off.post("x", (r) => (res = r));
    assert.equal(res.error, "irc_disabled");
    const dead = new FeedbackIrc({
      host: "127.0.0.1", port: 1, intervalMs: 20, maxLineAgeMs: 120, backoffMinMs: 30, backoffMaxMs: 40,
    });
    const out = [];
    dead.post("never arrives", (r) => out.push(r));
    assert.ok(await until(() => out.length === 1));
    assert.equal(out[0].error, "expired");
    dead.stop();
  });
});
