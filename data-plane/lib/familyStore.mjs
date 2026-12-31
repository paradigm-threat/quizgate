import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute } from "node:path";

const require = createRequire(import.meta.url);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const hex = (value, length) => typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value);
const lifetime = 10 * 60_000;

export function familyError(status, code) {
  return Object.assign(new Error(code), { status, code });
}

export function createFamilyStore(path, key, now = Date.now) {
  const { DatabaseSync } = require("node:sqlite");
  if (path !== ":memory:") {
    if (!isAbsolute(path)) throw new Error("QUIZGATE_FAMILY_DB must be an absolute private path");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  }
  const db = path === ":memory:" ? new DatabaseSync(path) : openPrivateDb(DatabaseSync, path);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, email_key TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS learners(id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id),
      number INTEGER NOT NULL, UNIQUE(account, number));
    CREATE TABLE IF NOT EXISTS installs(uuid TEXT PRIMARY KEY, learner TEXT NOT NULL REFERENCES learners(id),
      previous TEXT UNIQUE REFERENCES installs(uuid), email_hash TEXT NOT NULL, secret_hash TEXT UNIQUE,
      registered INTEGER NOT NULL, activated INTEGER NOT NULL, retired INTEGER, last_upload INTEGER,
      CHECK(previous IS NULL OR previous <> uuid));
    CREATE TABLE IF NOT EXISTS registrations(uuid TEXT PRIMARY KEY, email_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pairings(code_hash TEXT PRIMARY KEY, uuid TEXT NOT NULL UNIQUE,
      secret_hash TEXT NOT NULL UNIQUE, registered INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS transfers(id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id),
      pairing TEXT NOT NULL, previous TEXT, learner TEXT, legacy_email_hash TEXT, otp_hash TEXT,
      expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, result TEXT, confirmed INTEGER);
    CREATE TABLE IF NOT EXISTS days(uuid TEXT NOT NULL REFERENCES installs(uuid), day TEXT NOT NULL,
      body TEXT NOT NULL, PRIMARY KEY(uuid, day));
    CREATE TABLE IF NOT EXISTS rates(key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
  `);
  const query = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const write = (sql, ...args) => db.prepare(sql).run(...args);
  const mac = (purpose, value) => createHmac("sha256", key).update(purpose).update("\0").update(value).digest("hex");
  const transaction = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  const account = (email) => query("SELECT id FROM accounts WHERE email_key=?", mac("account", email))?.id;
  const install = (uuid) => query("SELECT * FROM installs WHERE uuid=?", uuid);
  const owner = (uuid) => query("SELECT l.account FROM installs i JOIN learners l ON l.id=i.learner WHERE i.uuid=?", uuid)?.account;
  const learner = (id, parent) => query("SELECT * FROM learners WHERE id=? AND account=?", id, parent);
  const history = (uuid) => all("SELECT body FROM days WHERE uuid=? ORDER BY day", uuid)
    .map(({ body }) => JSON.parse(body));
  const saveDay = (uuid, row) => write(
    "INSERT INTO days VALUES(?, ?, ?) ON CONFLICT(uuid,day) DO UPDATE SET body=excluded.body",
    uuid, row.day, JSON.stringify(row));
  const newLearner = (parent) => {
    const id = randomUUID();
    const { next } = query("SELECT coalesce(max(number),0)+1 AS next FROM learners WHERE account=?", parent);
    write("INSERT INTO learners VALUES(?,?,?)", id, parent, next);
    return id;
  };
  const pendingBySecret = (secret) => query("SELECT * FROM pairings WHERE secret_hash=? AND expires>?", secret, now());
  const publicDevice = (row) => ({
    reference: row.uuid, label: "Device …" + row.uuid.slice(-4),
    previous: row.previous, registered_at: row.registered,
    activated_at: row.activated, retired_at: row.retired,
  });

  function candidate(parent, pair, from, selected, legacyHash) {
    if (!pair || pair.expires <= now() || install(pair.uuid) || query("SELECT 1 FROM registrations WHERE uuid=?", pair.uuid)) throw familyError(409, "pairing_unavailable");
    if (from === pair.uuid) throw familyError(409, "device_conflict");
    const old = from ? install(from) : null;
    if (old) {
      if (owner(from) !== parent || old.retired != null || (selected && old.learner !== selected)) {
        throw familyError(409, "device_conflict");
      }
      return old.learner;
    }
    if (from && (!legacyHash || selected)) throw familyError(409, "device_conflict");
    if (selected && !learner(selected, parent)) throw familyError(404, "learner_unavailable");
    return selected;
  }

  return {
    close: () => db.close(),
    account,
    signInDevice(email) {
      const parent = account(email);
      if (!parent) return null;
      return query(`SELECT i.uuid FROM installs i JOIN learners l ON l.id=i.learner
        WHERE l.account=? ORDER BY i.retired IS NOT NULL, i.activated, i.uuid LIMIT 1`, parent)?.uuid || null;
    },
    install,
    history,
    readDay: (uuid, day) => {
      const rec = query("SELECT body FROM days WHERE uuid=? AND day=?", uuid, day);
      return rec ? JSON.parse(rec.body) : null;
    },
    acceptsDevice(uuid, secret) {
      const row = hex(secret, 64) && install(uuid);
      return Boolean(row && row.retired == null && row.secret_hash === hash(secret));
    },
    rateLimit(subject, limit, ms) {
      return transaction(() => {
        const name = mac("rate", subject);
        const time = now();
        write("DELETE FROM rates WHERE expires<=?", time);
        const rec = query("SELECT hits FROM rates WHERE key=?", name);
        if (rec && rec.hits >= limit) return false;
        write("INSERT INTO rates VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=hits+1", name, time + ms);
        return true;
      });
    },
    reserveEmail(uuid, prior, requested) {
      return transaction(() => {
        const current = install(uuid)?.email_hash
          || query("SELECT email_hash FROM registrations WHERE uuid=?", uuid)?.email_hash || prior;
        if (current && requested && current !== requested) throw familyError(409, "email_change_requires_verification");
        const chosen = current || requested;
        if (chosen) write("INSERT OR IGNORE INTO registrations VALUES(?,?)", uuid, chosen);
        return chosen || null;
      });
    },
    claim(email, uuid, emailHash) {
      return transaction(() => {
        const emailKey = mac("account", email);
        write("INSERT OR IGNORE INTO accounts VALUES(?,?)", randomUUID(), emailKey);
        const parent = account(email);
        const old = install(uuid);
        if (old) {
          if (owner(uuid) !== parent) throw familyError(403, "device_unavailable");
          return old.learner;
        }
        const id = newLearner(parent);
        const time = now();
        write("INSERT INTO installs(uuid,learner,email_hash,registered,activated) VALUES(?,?,?,?,?)",
          uuid, id, emailHash, time, time);
        return id;
      });
    },
    pair(uuid, secret, code, knownEmail) {
      if (!hex(secret, 64) || !hex(code, 24)) throw familyError(400, "invalid_pairing");
      return transaction(() => {
        const time = now();
        write("DELETE FROM pairings WHERE expires<=?", time);
        write("DELETE FROM transfers WHERE expires<=? AND result IS NULL", time);
        if (install(uuid) || knownEmail || query("SELECT 1 FROM registrations WHERE uuid=?", uuid)) {
          throw familyError(409, "pairing_unavailable");
        }
        const existing = query("SELECT * FROM pairings WHERE uuid=?", uuid);
        if (existing && existing.secret_hash !== hash(secret)) throw familyError(409, "pairing_unavailable");
        write(`INSERT INTO pairings VALUES(?,?,?,?,?)
          ON CONFLICT(uuid) DO UPDATE SET code_hash=excluded.code_hash, expires=excluded.expires`,
          hash(code), uuid, hash(secret), existing?.registered ?? time, time + lifetime);
        return { expires_in_s: lifetime / 1000 };
      });
    },
    status(secret) {
      if (!hex(secret, 64)) throw familyError(401, "unauthorized");
      const row = query("SELECT * FROM installs WHERE secret_hash=?", hash(secret));
      if (row) return row.retired == null ? "active" : "retired";
      if (pendingBySecret(hash(secret))) return "pending";
      return "expired";
    },
    prepare(parent, { code, previous, selected, legacyHash }, otp) {
      if (!hex(code, 24)) throw familyError(400, "invalid_pairing");
      return transaction(() => {
        const pairing = hash(code);
        const pair = query("SELECT * FROM pairings WHERE code_hash=?", pairing);
        const chosen = candidate(parent, pair, previous, selected, legacyHash);
        const id = randomUUID();
        const expires = Math.min(pair.expires, now() + lifetime);
        write(`INSERT INTO transfers(id,account,pairing,previous,learner,legacy_email_hash,otp_hash,expires)
          VALUES(?,?,?,?,?,?,?,?)`, id, parent, pairing, previous, chosen, legacyHash, mac("transfer", id + otp), expires);
        return { id, expires_at: expires, new_device: publicDevice({ uuid: pair.uuid, registered: pair.registered }),
          old_device: previous ? { label: "Device …" + previous.slice(-4), registered_at: install(previous)?.registered ?? null } : null,
          learner_number: chosen ? learner(chosen, parent).number : null };
      });
    },
    cancel(parent, id) {
      write("DELETE FROM transfers WHERE account=? AND id=? AND result IS NULL", parent, id);
    },
    confirm(parent, id, otp, emailHashFor, legacyDayRows, currentLegacyHash) {
      const outcome = transaction(() => {
        const tx = query("SELECT * FROM transfers WHERE id=? AND account=?", id, parent);
        if (!tx) throw familyError(404, "transfer_unavailable");
        if (tx.result) return { ...JSON.parse(tx.result), repeated: true };
        if (tx.expires <= now() || tx.attempts >= 5 || !/^\d{6}$/.test(otp)) {
          throw familyError(409, "transfer_unavailable");
        }
        const valid = timingSafeEqual(Buffer.from(tx.otp_hash, "hex"), Buffer.from(mac("transfer", id + otp), "hex"));
        if (!valid) {
          write("UPDATE transfers SET attempts=attempts+1 WHERE id=?", id);
          return { wrongCode: true };
        }
        const pair = query("SELECT * FROM pairings WHERE code_hash=?", tx.pairing);
        const from = tx.previous;
        const old = from ? install(from) : null;
        if (from && !old && currentLegacyHash(from) !== tx.legacy_email_hash) throw familyError(409, "device_conflict");
        const chosen = candidate(parent, pair, from, tx.learner, tx.legacy_email_hash) || newLearner(parent);
        const time = now();
        if (from) {
          // Snapshot previously accepted Relay rows at the cutover. Subsequent relay uploads
          // from a legacy client cannot modify a retired device's Parent Admin history.
          const rows = legacyDayRows(from);
          if (!old) {
            write("INSERT INTO installs(uuid,learner,email_hash,registered,activated) VALUES(?,?,?,?,?)",
              from, chosen, tx.legacy_email_hash, time, time);
          }
          for (const row of rows) {
            if (!query("SELECT 1 FROM days WHERE uuid=? AND day=?", from, row.day)) saveDay(from, row);
          }
          write("UPDATE installs SET retired=? WHERE uuid=?", time, from);
        }
        write(`INSERT INTO installs(uuid,learner,previous,email_hash,secret_hash,registered,activated)
          VALUES(?,?,?,?,?,?,?)`, pair.uuid, chosen, from, emailHashFor(pair.uuid), pair.secret_hash, pair.registered, time);
        write("DELETE FROM pairings WHERE code_hash=?", tx.pairing);
        const result = { learner_id: chosen, device: publicDevice(install(pair.uuid)) };
        write("UPDATE transfers SET result=?, confirmed=?, otp_hash=NULL WHERE id=?", JSON.stringify(result), time, id);
        return result;
      });
      if (outcome.wrongCode) throw familyError(401, "invalid_confirmation");
      return outcome;
    },
    overview(parent) {
      return all("SELECT id,number FROM learners WHERE account=? ORDER BY number", parent)
        .map((row) => ({ ...row, devices: all("SELECT * FROM installs WHERE learner=? ORDER BY activated, uuid", row.id).map(publicDevice) }));
    },
    learnerDevices(parent, id) {
      if (!learner(id, parent)) throw familyError(404, "learner_unavailable");
      return all("SELECT * FROM installs WHERE learner=? ORDER BY activated,uuid", id).map(publicDevice);
    },
    upload(secret, items, normalize) {
      if (!hex(secret, 64)) throw familyError(401, "unauthorized");
      return transaction(() => {
        const row = query("SELECT * FROM installs WHERE secret_hash=?", hash(secret));
        if (!row) throw familyError(401, "unauthorized");
        if (row.retired != null) throw familyError(409, "device_retired");
        let changed = false;
        for (const item of items) {
          const existing = query("SELECT body FROM days WHERE uuid=? AND day=?", row.uuid, item.day);
          const old = existing ? JSON.parse(existing.body) : null;
          const day = normalize(row.uuid, item, old);
          // A delayed cumulative snapshot may arrive after a richer upload.
          if (old && (day.today.asked < old.today.asked || sameDay(old, day))) continue;
          if (row.last_upload != null && now() - row.last_upload < 3_600_000) {
            throw Object.assign(familyError(429, "rate_limited"), { retryAfter: Math.ceil((3_600_000 - (now() - row.last_upload)) / 1000) });
          }
          saveDay(row.uuid, day);
          changed = true;
        }
        if (changed) write("UPDATE installs SET last_upload=? WHERE uuid=?", now(), row.uuid);
      });
    },
  };
}

function sameDay(a, b) {
  const contents = ({ received_at_ms, sync_count, snapshot_at_ms, ...data }) => JSON.stringify(data);
  return contents(a) === contents(b);
}

function openPrivateDb(Database, path) {
  const before = process.umask(0o077);
  try {
    return new Database(path);
  } finally {
    process.umask(before);
  }
}

let configured;
export function familyStore() {
  if (process.env.QUIZGATE_FAMILY_DB == null) return null;
  const key = process.env.QUIZGATE_FAMILY_SECRET;
  if (!key || key.length < 32) throw new Error("Set a strong QUIZGATE_FAMILY_SECRET for the private family store");
  configured ||= createFamilyStore(process.env.QUIZGATE_FAMILY_DB, key);
  return configured;
}
