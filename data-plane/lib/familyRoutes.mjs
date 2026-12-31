import { randomInt } from "node:crypto";
import { sessionFromAuthHeader, getAdminEmailHash } from "./adminAuth.mjs";
import { buildDayBatch, assertDayKey, listDayBatchesForUuid, listLegacyAndTipDays } from "./dayBatch.mjs";
import { emailMatchesHash, hashEmailForUuid } from "./emailHash.mjs";
import { familyError, familyStore } from "./familyStore.mjs";
import { sendParentRegisteredEmail, sendTwoFactorEmail } from "./mail.mjs";
import { isUuid } from "./userStore.mjs";

const success = (data = {}, status = 200) => ({ status, body: { ok: true, ...data } });
const bearer = (header) => /^Bearer ([a-f0-9]{64})$/.exec(header || "")?.[1];
const uuidOrNull = (value) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !isUuid(value)) throw familyError(400, "invalid_reference");
  return value.toLowerCase();
};

function verifyParent(header) {
  const session = sessionFromAuthHeader(header);
  const email = session?.email_norm;
  const uuid = session?.uuid;
  const known = isUuid(uuid) && getAdminEmailHash(uuid);
  if (typeof email !== "string" || !known || !emailMatchesHash(email, uuid, known)) {
    throw familyError(401, "unauthorized");
  }
  return { email, uuid, emailHash: known };
}

function timeline(devices, selected, daysFor) {
  if (selected && !devices.some(({ reference }) => reference === selected)) {
    throw familyError(404, "device_unavailable");
  }
  const totals = new Map();
  for (const device of devices) {
    if (selected && selected !== device.reference) continue;
    for (const row of daysFor(device.reference, 0)) {
      if (!row.day || !row.today) continue;
      const counts = totals.get(row.day) || {};
      for (const [key, n] of Object.entries(row.today)) {
        if (Number.isSafeInteger(n) && n >= 0) counts[key] = (counts[key] || 0) + n;
      }
      totals.set(row.day, counts);
    }
  }
  return Array.from(totals, ([day, counts]) => ({ day, counts })).sort((a, b) => b.day.localeCompare(a.day));
}

export function createFamilyRoutes({ store = familyStore, authenticate = verifyParent, lookup = getAdminEmailHash,
  mail = sendTwoFactorEmail, welcome = sendParentRegisteredEmail, daysFor = listDayBatchesForUuid,
  legacyDays = (uuid) => listLegacyAndTipDays(uuid, 0, { strict: true }) } = {}) {
  return async (method, path, header, body, ip) => {
    try {
      const db = store();
      if (!db) throw familyError(404, "not_found");
      const limited = (name, key, max, duration) => {
        if (!db.rateLimit(name + ":" + key, max, duration)) throw familyError(429, "rate_limited");
      };
      if (method === "POST" && path === "/v1/family/device/pair") {
        limited("pair", ip, 30, 600_000);
        const uuid = uuidOrNull(body.uuid);
        if (!uuid) throw familyError(400, "invalid_pairing");
        return success(db.pair(uuid, bearer(header), body.code, lookup(uuid)), 201);
      }
      if (method === "GET" && path === "/v1/family/device/status") {
        return success({ state: db.status(bearer(header)) });
      }
      if (method === "POST" && path === "/v1/family/device/stats") {
        const items = body.days;
        if (!Array.isArray(items) || items.length < 1 || items.length > 8) throw familyError(400, "invalid_days");
        const seen = new Set();
        for (const item of items) {
          if (!item || typeof item.day !== "string" || !item.today || typeof item.today !== "object"
              || Array.isArray(item.today) || seen.has(item.day)) throw familyError(400, "invalid_days");
          try { assertDayKey(item.day); } catch { throw familyError(400, "invalid_days"); }
          seen.add(item.day);
        }
        db.upload(bearer(header), items, buildDayBatch);
        return success({ result: { accepted: items.length } });
      }

      const { uuid, email, emailHash } = authenticate(header);
      const parent = db.account(email);
      if (method === "POST" && path === "/v1/family/claim") {
        return success({ learner_id: db.claim(email, uuid, emailHash) });
      }
      if (method === "GET" && path === "/v1/family") {
        return success({ learners: parent ? db.overview(parent) : [], can_claim: !db.install(uuid) });
      }
      if (!parent) throw familyError(409, "claim_required");

      const progress = /^\/v1\/family\/learners\/([a-f0-9-]{36})\/progress$/.exec(path);
      if (method === "POST" && progress && isUuid(progress[1])) {
        return success({ days: timeline(db.learnerDevices(parent, progress[1]), uuidOrNull(body.device), daysFor) });
      }
      if (method === "POST" && path === "/v1/family/transfer/prepare") {
        limited("confirm-mail", parent, 5, 600_000);
        limited("confirm-ip", ip, 30, 600_000);
        const previous = uuidOrNull(body.previous);
        const selected = uuidOrNull(body.learner_id);
        const legacy = previous && !db.install(previous) ? lookup(previous) : null;
        const legacyHash = legacy && emailMatchesHash(email, previous, legacy) ? legacy : null;
        const otp = String(randomInt(0, 1_000_000)).padStart(6, "0");
        const tx = db.prepare(parent, { code: body.code, previous, selected, legacyHash }, otp);
        try {
          await mail(email, otp, { purpose: "device_transfer", previousLabel: tx.old_device?.label,
            newLabel: tx.new_device.label, learnerNumber: tx.learner_number });
        } catch {
          db.cancel(parent, tx.id);
          throw familyError(503, "confirmation_email_unavailable");
        }
        return success(tx);
      }
      if (method === "POST" && path === "/v1/family/transfer/cancel") {
        if (typeof body.id !== "string" || !isUuid(body.id)) throw familyError(400, "invalid_confirmation");
        db.cancel(parent, body.id);
        return success();
      }
      if (method === "POST" && path === "/v1/family/transfer/confirm") {
        limited("confirm", parent, 25, 600_000);
        if (typeof body.id !== "string" || !isUuid(body.id) || typeof body.code !== "string") {
          throw familyError(400, "invalid_confirmation");
        }
        const completed = db.confirm(parent, body.id, body.code, (id) => hashEmailForUuid(email, id), legacyDays, lookup);
        if (!completed.repeated) {
          try {
            await welcome(email, { uuid: completed.device.reference, transfer: true });
          } catch {
            completed.registration_email_sent = false;
          }
        }
        return success(completed);
      }
      throw familyError(404, "not_found");
    } catch (err) {
      if (err.message === "quizgate_history_unavailable") {
        return { status: 503, body: { error: "history_unavailable" } };
      }
      if (!err.status) throw err;
      return { status: err.status, body: { error: err.code }, retryAfter: err.retryAfter };
    }
  };
}
