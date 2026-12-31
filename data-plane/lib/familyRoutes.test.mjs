import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createFamilyStore, familyError } from "./familyStore.mjs";
import { hashEmailForUuid } from "./emailHash.mjs";
import { createFamilyRoutes } from "./familyRoutes.mjs";
import { createTransferAssistance } from "./transferAssistance.mjs";

const prefix = "/v1/family";
const today = new Date().toISOString().slice(0, 10);
const upload = (asked) => ({ days: [{ day: today, today: { asked, right: asked } }] });
const otpEmail = "parent@example.test";
const otherEmail = "other@example.test";
const legacyRow = { day: today, today: { asked: 2, right: 1 } };

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "quizgate-family-"));
  const dbPath = join(root, "state.sqlite");
  const db = createFamilyStore(dbPath, "test-secret-dedicated-to-family-testing");
  const otherDb = createFamilyStore(dbPath, "test-secret-dedicated-to-family-testing");
  t.after(() => { otherDb.close(); db.close(); rmSync(root, { recursive: true, force: true }); });
  const original = randomUUID(), outsider = randomUUID();
  const sessions = new Map([["parent", [otpEmail, original]], ["other", [otherEmail, outsider]]]);
  const lookups = new Map([[original, hashEmailForUuid(otpEmail, original)], [outsider, hashEmailForUuid(otherEmail, outsider)]]);
  const mail = [];
  const welcomed = [];
  const legacy = new Map([[original, [legacyRow]]]);
  const authenticate = (who) => {
    if (!sessions.has(who)) throw familyError(401, "unauthorized");
    const [email, uuid] = sessions.get(who);
    return { email, uuid, emailHash: lookups.get(uuid) };
  };
  const routes = (store) => createFamilyRoutes({
    store: () => store, authenticate, lookup: (id) => lookups.get(id) || db.install(id)?.email_hash,
    mail: async (email, code, details) => mail.push({ email, code, details }),
    approvalMail: async (email, url, details) => mail.push({ email, url, details }),
    welcome: async (email, details) => welcomed.push({ email, ...details }),
    daysFor: (id) => db.install(id)?.secret_hash || db.install(id)?.retired != null
      ? db.history(id) : legacy.get(id) || [],
    legacyDays: (id) => legacy.get(id) || [],
  });
  const handler = routes(db);
  const second = routes(otherDb);
  const call = (path, body, auth = "parent", ip = "fixture", route = handler) =>
    route(body === undefined ? "GET" : "POST", prefix + path, auth, body || {}, ip);
  const pair = async (ip = "fixture") => {
    const uuid = randomUUID(), secret = randomBytes(32).toString("hex"), code = randomBytes(12).toString("hex");
    const auth = "Bearer " + secret;
    assert.equal((await call("/device/pair", { uuid, code }, auth, ip)).status, 201);
    return { uuid, code, auth };
  };
  const prepare = async (body, auth = "parent") => {
    const result = await call("/transfer/prepare", body, auth);
    assert.equal(result.status, 200);
    return { id: result.body.id, code: mail.at(-1).code };
  };
  const assist = createTransferAssistance({ store: () => db,
    mail: async (email, url, details) => mail.push({ email, url, details }) });
  return { db, otherDb, original, outsider, call, second, pair, prepare, legacy, mail, welcomed, assist };
}

test("multiple active devices follow one learner while one device is replaced", async (t) => {
  const f = fixture(t);
  assert.equal((await f.call("/claim", {}, "agent")).status, 401);
  const learner_id = (await f.call("/claim", {})).body.learner_id;
  const phone = await f.pair();
  const tablet = await f.pair();
  assert.equal((await f.call("/device/stats", upload(7), phone.auth)).status, 401);
  const add = await f.prepare({ code: phone.code, learner_id });
  assert.equal((await f.call("/transfer/confirm", add)).status, 200);
  assert.equal((await f.call("/device/stats", upload(3), phone.auth)).status, 200);
  assert.equal((await f.call("/device/stats", upload(3), phone.auth)).status, 200);
  assert.equal((await f.call("/device/stats", upload(1), phone.auth)).status, 200);
  assert.equal(f.db.history(phone.uuid)[0].today.asked, 3);
  assert.equal((await f.call("/device/stats", upload(99), phone.auth)).status, 429);

  const swap = await f.prepare({ code: tablet.code, previous: f.original });
  assert.equal((await f.call("/transfer/confirm", swap, "other")).status, 409);
  const rejected = swap.code === "000000" ? "000001" : "000000";
  assert.equal((await f.call("/transfer/confirm", { id: swap.id, code: rejected })).status, 401);
  const done = await f.call("/transfer/confirm", swap);
  assert.equal(done.body.device.previous, f.original);
  assert.equal((await f.call("/transfer/confirm", swap)).body.repeated, true);
  assert.equal(f.welcomed.length, 2);
  assert.equal((await f.call("/device/status", undefined, phone.auth)).body.state, "active");
  assert.equal((await f.call("/device/stats", upload(5), tablet.auth)).status, 200);
  f.legacy.set(f.original, [{ ...legacyRow, today: { asked: 999 } }]);

  const sibling = await f.pair();
  const siblingTx = await f.prepare({ code: sibling.code });
  const newLearner = (await f.call("/transfer/confirm", siblingTx)).body.learner_id;
  assert.notEqual(newLearner, learner_id);
  await f.call("/device/stats", upload(11), sibling.auth);
  const stats = await f.call(`/learners/${learner_id}/progress`, {});
  assert.deepEqual(stats.body.days[0].counts, { asked: 10, right: 9, wrong: 0, skipped: 0 });
  assert.equal((await f.call(`/learners/${learner_id}/progress`, { device: sibling.uuid })).status, 404);
  const before = await f.call(`/learners/${learner_id}/progress`, { device: f.original });
  assert.equal(before.body.days[0].counts.asked, 2);

  const replacement = await f.pair();
  const secondSwap = await f.prepare({ code: replacement.code, previous: tablet.uuid });
  assert.equal((await f.call("/transfer/confirm", secondSwap)).status, 200);
  assert.equal((await f.call("/device/stats", upload(99), tablet.auth)).body.error, "device_retired");
  assert.equal((await f.call("/device/status", undefined, phone.auth)).body.state, "active");
  assert.equal(f.db.history(tablet.uuid)[0].today.asked, 5);
});

test("a concurrent replacement across two connections can only retire a device once", async (t) => {
  const f = fixture(t);
  await f.call("/claim", {});
  await f.call("/claim", {}, "other");
  const left = await f.pair(), right = await f.pair();
  assert.equal((await f.call("/transfer/prepare", { code: left.code, previous: f.original }, "other")).status, 409);
  const l = await f.prepare({ code: left.code, previous: f.original });
  const r = await f.prepare({ code: right.code, previous: f.original });
  const results = await Promise.all([f.call("/transfer/confirm", l), f.call("/transfer/confirm", r, "parent", "fixture", f.second)]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
  const devices = (await f.call("")).body.learners[0].devices;
  assert.equal(devices.filter((d) => d.previous === f.original).length, 1);
  assert.equal(devices.filter((d) => d.retired_at == null).length, 1);
});

test("twenty resets keep a linear chain, linked through new UUIDs", async (t) => {
  const f = fixture(t);
  const { learner_id } = (await f.call("/claim", {})).body;
  const parent = f.db.account(otpEmail);
  let previous = f.original;
  let previousAuth = null;
  for (let i = 0; i < 20; i++) {
    const next = await f.pair();
    const { id } = f.db.prepare(parent, { code: next.code, previous, selected: null, legacyHash: null }, "123456");
    const result = f.db.confirm(parent, id, "123456", (uuid) => hashEmailForUuid(otpEmail, uuid), () => [], () => null);
    assert.equal(result.learner_id, learner_id);
    assert.equal(result.device.previous, previous);
    assert.equal((await f.call("/device/status", undefined, next.auth)).body.state, "active");
    if (previousAuth) assert.equal((await f.call("/device/status", undefined, previousAuth)).body.state, "retired");
    previous = next.uuid;
    previousAuth = next.auth;
  }
  const devices = f.db.learnerDevices(parent, learner_id);
  assert.equal(devices.length, 21);
  assert.equal(devices.filter((device) => device.retired_at == null).length, 1);
  assert.equal(devices.find((device) => device.retired_at == null).reference, previous);
});

test("an established email binding cannot be replaced through the registration path", (t) => {
  const { db, original } = fixture(t);
  const prior = hashEmailForUuid(otpEmail, original);
  const different = hashEmailForUuid(otherEmail, original);
  assert.equal(db.reserveEmail(original, prior, null), prior);
  assert.throws(() => db.reserveEmail(original, null, different), /email_change_requires_verification/);
});


test("canceling a confirmation leaves both devices unchanged and permits a fresh request", async (t) => {
  const f = fixture(t);
  await f.call("/claim", {});
  const next = await f.pair();
  const tx = await f.prepare({ code: next.code, previous: f.original });
  assert.equal((await f.call("/transfer/cancel", { id: tx.id })).status, 200);
  assert.equal((await f.call("/transfer/confirm", tx)).status, 404);
  assert.equal(f.db.install(f.original).retired, null);
  assert.equal(f.db.install(next.uuid), undefined);
  const retry = await f.prepare({ code: next.code, previous: f.original });
  assert.equal((await f.call("/transfer/confirm", retry)).status, 200);
});


test("a helper can send the approval email once and only its link can move the learner's 31 days", async (t) => {
  const f = fixture(t);
  const days = Array.from({ length: 31 }, (_, i) => ({
    day: new Date(Date.parse(today) - i * 86400000).toISOString().slice(0, 10),
    today: { asked: i + 1, right: i },
  }));
  f.legacy.set(f.original, days);
  const { learner_id } = (await f.call("/claim", {})).body;
  const historyBefore = (await f.call(`/learners/${learner_id}/progress`, {})).body.days;
  const next = await f.pair();
  const request = await f.call("/transfer/share-request", { code: next.code, previous: f.original });
  assert.equal(request.status, 200);
  const { id, reference } = request.body;
  assert.equal(f.mail.length, 0);
  assert.equal((await f.call("/transfer/status", { id })).body.state, "ready_to_send");
  assert.equal((await f.assist("prepare_tablet_move", reference, { role: "public" })).error, "unauthorized");
  assert.equal((await f.assist("prepare_tablet_move", reference, { role: "parent", uuid: f.outsider })).error, "transfer_unavailable");
  assert.equal((await f.call("/transfer/approve-link", { token: reference }, "")).status, 404);
  const staff = { role: "transfer_staff" };
  const responses = await Promise.all([
    f.assist("prepare_tablet_move", reference, staff), f.assist("prepare_tablet_move", reference, staff),
  ]);
  assert.ok(responses.some((r) => r.state === "waiting_for_parent"));
  assert.equal(f.mail.length, 1);
  assert.equal(f.mail[0].email, otpEmail);
  const url = new URL(f.mail[0].url);
  assert.equal(url.origin + url.pathname, "https://admin.quizgate.app/approve-move");
  assert.equal(url.search, "");
  assert.equal((await f.call("/transfer/confirm", { id, code: "123456" })).status, 401);
  const token = url.hash.slice(1);
  assert.equal((await f.call("/transfer/review-link", { token }, "")).body.state, "waiting_for_parent");
  assert.equal(f.db.install(f.original).retired, null);
  assert.equal((await f.call("/device/status", undefined, next.auth)).body.state, "pending");
  const approved = await f.call("/transfer/approve-link", { token }, "");
  assert.equal(approved.body.state, "complete");
  assert.equal((await f.call("/transfer/approve-link", { token }, "")).body.state, "complete");
  assert.equal(f.welcomed.length, 1);
  assert.equal((await f.call("/device/status", undefined, next.auth)).body.state, "active");
  assert.equal((await f.assist("tablet_move_status", reference, staff)).state, "complete");
  assert.ok(f.db.install(f.original).retired);
  assert.deepEqual((await f.call(`/learners/${learner_id}/progress`, {})).body.days, historyBefore);
});

test("direct approval links expire or cancel without retiring the old device", async (t) => {
  const f = fixture(t);
  await f.call("/claim", {});
  const next = await f.pair();
  const { body: tx } = await f.call("/transfer/request", { code: next.code, previous: f.original });
  const token = new URL(f.mail.at(-1).url).hash.slice(1);
  assert.equal((await f.call("/transfer/review-link", { token }, "")).status, 200);
  assert.equal((await f.call("/transfer/cancel", { id: tx.id })).status, 200);
  assert.equal((await f.call("/transfer/approve-link", { token }, "")).status, 404);
  assert.equal(f.db.install(f.original).retired, null);
  const expired = f.db.sealApproval({ email: otpEmail, id: tx.id,
    code: randomBytes(32).toString("hex"), expires: Date.now() - 1 });
  assert.equal((await f.call("/transfer/approve-link", { token: expired }, "")).status, 409);
});


test("Intake issues an eight-character code and preserves legacy in-flight pairings", async (t) => {
  const f = fixture(t);
  await f.call("/claim", {});
  const olderApp = await f.pair();
  const newId = randomUUID();
  const auth = "Bearer " + randomBytes(32).toString("hex");
  const issue = await f.call("/device/pair", { uuid: newId }, auth);
  assert.equal(issue.status, 201);
  assert.match(issue.body.code, /^[2-9A-HJ-NP-Z]{8}$/);
  assert.equal(issue.body.expires_in_s, 600);
  assert.equal((await f.call("/transfer/prepare", { code: issue.body.code.toLowerCase() })).status, 200);
  assert.equal((await f.call("/transfer/prepare", { code: olderApp.code })).status, 200);
  const suppliedShort = await f.call("/device/pair", { uuid: randomUUID(), code: issue.body.code },
    "Bearer " + randomBytes(32).toString("hex"));
  assert.equal(suppliedShort.status, 400, "clients cannot choose their own short code");
  const suppliedLegacyCollision = await f.call("/device/pair", { uuid: randomUUID(), code: olderApp.code },
    "Bearer " + randomBytes(32).toString("hex"));
  assert.equal(suppliedLegacyCollision.status, 409);
  const again = await f.call("/device/pair", { uuid: newId }, auth);
  assert.equal(again.status, 201);
  assert.notEqual(again.body.code, issue.body.code);
  assert.equal((await f.call("/transfer/prepare", { code: issue.body.code })).status, 409);
});
