import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute } from "node:path";

const require = createRequire(import.meta.url);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const hex = (value, length) => typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value);
const lifetime = 10 * 60_000;
const pairingAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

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
    CREATE TABLE IF NOT EXISTS recovery_contacts(
      account TEXT PRIMARY KEY REFERENCES accounts(id), backup_key TEXT NOT NULL UNIQUE,
      sealed_contact TEXT NOT NULL, registered INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery_tokens(
      account TEXT NOT NULL REFERENCES accounts(id), purpose TEXT NOT NULL, token_hash TEXT NOT NULL,
      expires INTEGER NOT NULL, PRIMARY KEY(account,purpose));
    CREATE TABLE IF NOT EXISTS parent_signing_keys(
      account TEXT PRIMARY KEY REFERENCES accounts(id), public_key TEXT NOT NULL UNIQUE, registered INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS transfer_assistance(
      reference_hash TEXT PRIMARY KEY, transfer_id TEXT NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
      parent_uuid TEXT NOT NULL, sealed_approval TEXT NOT NULL, expires INTEGER NOT NULL,
      sent INTEGER, lease_until INTEGER,
      UNIQUE(transfer_id));
    CREATE TABLE IF NOT EXISTS days(uuid TEXT NOT NULL REFERENCES installs(uuid), day TEXT NOT NULL,
      body TEXT NOT NULL, PRIMARY KEY(uuid, day));
    CREATE TABLE IF NOT EXISTS rates(key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
  `);
  const query = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const write = (sql, ...args) => db.prepare(sql).run(...args);
  const mac = (purpose, value) => createHmac("sha256", key).update(purpose).update("\0").update(value).digest("hex");
  const pairingDigest = (value) => {
    const code = typeof value === "string" ? value.trim() : "";
    if (/^[2-9A-HJ-NP-Z]{8}$/i.test(code)) return mac("short-pairing", code.toUpperCase());
    if (/^[a-f0-9]{24}$/i.test(code)) return hash(code.toLowerCase());
    throw familyError(400, "invalid_pairing");
  };
  const approvalKey = Buffer.from(mac("transfer-link-key", "v1"), "hex");
  const recoveryKey = Buffer.from(mac("account-recovery-key", "v1"), "hex");

  function seal(data, key, context) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(context));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
  }

  function unseal(token, key, context) {
    if (typeof token !== "string" || token.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(token)) {
      throw familyError(404, "invalid_link");
    }
    try {
      const packed = Buffer.from(token, "base64url");
      const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(packed.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString());
    } catch {
      throw familyError(404, "invalid_link");
    }
  }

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
      // Earlier Android builds send their own long code. Current builds request one from Intake.
      if (!hex(secret, 64) || (code != null && !hex(code, 24))) throw familyError(400, "invalid_pairing");
      return transaction(() => {
        const time = now();
        write("DELETE FROM pairings WHERE expires<=?", time);
        write("DELETE FROM transfers WHERE expires<=? AND result IS NULL", time);
        if (install(uuid) || knownEmail || query("SELECT 1 FROM registrations WHERE uuid=?", uuid)) {
          throw familyError(409, "pairing_unavailable");
        }
        const secretHash = hash(secret);
        const existing = query("SELECT * FROM pairings WHERE uuid=?", uuid);
        if ((existing && existing.secret_hash !== secretHash) ||
            query("SELECT 1 FROM pairings WHERE secret_hash=? AND uuid<>?", secretHash, uuid)) {
          throw familyError(409, "pairing_unavailable");
        }
        let issued;
        let digest;
        if (code == null) {
          for (let attempt = 0; attempt < 5; attempt++) {
            const candidateCode = Array.from({ length: 8 }, () => pairingAlphabet[randomInt(pairingAlphabet.length)]).join("");
            const candidateDigest = pairingDigest(candidateCode);
            if (!query("SELECT 1 FROM pairings WHERE code_hash=?", candidateDigest)) {
              issued = candidateCode;
              digest = candidateDigest;
              break;
            }
          }
        } else {
          digest = pairingDigest(code);
          if (query("SELECT 1 FROM pairings WHERE code_hash=? AND uuid<>?", digest, uuid)) {
            throw familyError(409, "pairing_unavailable");
          }
        }
        if (!digest) throw familyError(503, "pairing_unavailable");
        write(`INSERT INTO pairings VALUES(?,?,?,?,?)
          ON CONFLICT(uuid) DO UPDATE SET code_hash=excluded.code_hash, expires=excluded.expires`,
          digest, uuid, secretHash, existing?.registered ?? time, time + lifetime);
        return { expires_in_s: lifetime / 1000, ...(issued ? { code: issued } : {}) };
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
      const pairing = pairingDigest(code);
      return transaction(() => {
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
    sealApproval(data) {
      return seal(data, approvalKey, "quizgate-transfer-approval-v1");
    },
    openApproval(token) {
      let data;
      try {
        data = unseal(token, approvalKey, "quizgate-transfer-approval-v1");
      } catch {
        throw familyError(404, "transfer_unavailable");
      }
      if (data.expires <= now()) throw familyError(409, "transfer_unavailable");
      const parent = account(data.email);
      if (!parent) throw familyError(404, "transfer_unavailable");
      return { ...data, parent };
    },
    issueRecoveryToken(parent, purpose, details) {
      const expires = now() + lifetime;
      const token = seal({ ...details, parent, expires }, recoveryKey, "quizgate-recovery-" + purpose);
      write(`INSERT INTO recovery_tokens VALUES(?,?,?,?) ON CONFLICT(account,purpose)
        DO UPDATE SET token_hash=excluded.token_hash, expires=excluded.expires`, parent, purpose, hash(token), expires);
      return token;
    },
    finishRecoveryToken(token, purpose, handle) {
      const data = unseal(token, recoveryKey, "quizgate-recovery-" + purpose);
      return transaction(() => {
        const deleted = write("DELETE FROM recovery_tokens WHERE account=? AND purpose=? AND token_hash=? AND expires>?",
          data.parent, purpose, hash(token), now());
        if (!deleted.changes) throw familyError(404, "invalid_link");
        return handle(data);
      });
    },
    saveRecoveryContact(parent, primary, backup) {
      if (account(primary) !== parent || primary === backup) throw familyError(409, "invalid_recovery_contact");
      const backupKey = mac("recovery-address", backup);
      const owner = query("SELECT account FROM recovery_contacts WHERE backup_key=?", backupKey)?.account;
      if (owner && owner !== parent) throw familyError(409, "invalid_recovery_contact");
      const payload = seal({ primary, backup }, recoveryKey, "quizgate-recovery-contact-v1");
      write(`INSERT INTO recovery_contacts VALUES(?,?,?,?) ON CONFLICT(account)
        DO UPDATE SET backup_key=excluded.backup_key, sealed_contact=excluded.sealed_contact, registered=excluded.registered`,
        parent, backupKey, payload, now());
    },
    recoveryContact(backup) {
      const record = query("SELECT * FROM recovery_contacts WHERE backup_key=?", mac("recovery-address", backup));
      if (!record) return null;
      return { ...unseal(record.sealed_contact, recoveryKey, "quizgate-recovery-contact-v1"), parent: record.account };
    },
    recoveryOverview(parent) {
      const row = query("SELECT sealed_contact FROM recovery_contacts WHERE account=?", parent);
      const key = query("SELECT public_key FROM parent_signing_keys WHERE account=?", parent)?.public_key;
      return { backup_configured: Boolean(row), public_key: key ?? null };
    },
    saveSigningKey(parent, key) {
      const existing = query("SELECT account FROM parent_signing_keys WHERE public_key=?", key);
      if (existing && existing.account !== parent) throw familyError(409, "signing_key_unavailable");
      write(`INSERT INTO parent_signing_keys VALUES(?,?,?) ON CONFLICT(account)
        DO UPDATE SET public_key=excluded.public_key, registered=excluded.registered`, parent, key, now());
    },
    removeRecoveryMethod(parent, method) {
      if (method === "email") {
        write("DELETE FROM recovery_contacts WHERE account=?", parent);
        write("DELETE FROM recovery_tokens WHERE account=?", parent);
      } else if (method === "signing-key") {
        write("DELETE FROM parent_signing_keys WHERE account=?", parent);
        write("DELETE FROM recovery_tokens WHERE account=? AND purpose IN ('key','login-key')", parent);
      }
    },
    revokeUnfinishedTransfers(parent) {
      write("DELETE FROM transfers WHERE account=? AND result IS NULL", parent);
    },
    transferStatus(parent, id) {
      const tx = query("SELECT * FROM transfers WHERE id=? AND account=?", id, parent);
      if (!tx) throw familyError(404, "transfer_unavailable");
      if (tx.result) return { state: "complete" };
      const pair = query("SELECT * FROM pairings WHERE code_hash=?", tx.pairing);
      if (!pair || tx.expires <= now() || tx.attempts >= 5) return { state: "expired" };
      const help = query("SELECT sent, lease_until FROM transfer_assistance WHERE transfer_id=?", id);
      return {
        state: help && help.sent == null ? (help.lease_until > now() ? "sending" : "ready_to_send") : "waiting_for_parent",
        previous_label: tx.previous ? "Device …" + tx.previous.slice(-4) : null,
        new_label: "Device …" + pair.uuid.slice(-4),
        learner_number: tx.learner ? learner(tx.learner, parent)?.number : null,
        expires_at: tx.expires,
      };
    },
    saveAssistance(reference, transferId, uuid, sealed, expires) {
      write("DELETE FROM transfer_assistance WHERE expires<=?", now());
      write("INSERT INTO transfer_assistance(reference_hash,transfer_id,parent_uuid,sealed_approval,expires) VALUES(?,?,?,?,?)",
        hash(reference), transferId, uuid, sealed, expires);
    },
    assistance(reference, uuid, { send = false, staff = false } = {}) {
      if (!hex(reference, 24)) throw familyError(404, "transfer_unavailable");
      return transaction(() => {
        const digest = hash(reference);
        const row = query(`SELECT h.*, t.result FROM transfer_assistance h
          JOIN transfers t ON t.id=h.transfer_id WHERE reference_hash=?`, digest);
        if (!row || (!staff && row.parent_uuid !== uuid)) throw familyError(404, "transfer_unavailable");
        if (row.expires <= now()) return { state: "expired" };
        if (row.result) return { state: "complete" };
        if (row.sent != null) return { state: "waiting_for_parent" };
        if ((row.lease_until ?? 0) > now()) return { state: "sending" };
        if (!send) return { state: "ready_to_send" };
        write("UPDATE transfer_assistance SET lease_until=? WHERE reference_hash=?", now() + 30_000, digest);
        return { state: "sending", sealed: row.sealed_approval };
      });
    },
    finishAssistance(reference, sent) {
      write("UPDATE transfer_assistance SET sent=?, lease_until=NULL WHERE reference_hash=?", sent ? now() : null, hash(reference));
    },
    cancel(parent, id) {
      write("DELETE FROM transfers WHERE account=? AND id=? AND result IS NULL", parent, id);
    },
    confirm(parent, id, otp, emailHashFor, legacyDayRows, currentLegacyHash) {
      const outcome = transaction(() => {
        const tx = query("SELECT * FROM transfers WHERE id=? AND account=?", id, parent);
        if (!tx) throw familyError(404, "transfer_unavailable");
        if (tx.result) return { ...JSON.parse(tx.result), repeated: true };
        if (tx.expires <= now() || tx.attempts >= 5 || !(/^\d{6}$/.test(otp) || hex(otp, 64))) {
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
