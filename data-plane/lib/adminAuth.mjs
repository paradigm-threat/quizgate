/**
 * Ephemeral OTP + session store for admin.quizgate.app (PVC/local disk).
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  unlinkSync,
  readdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { generateOtp, sendTwoFactorEmail, smtpConfigured } from "./mail.mjs";
import { emailMatchesHash, normalizeEmail } from "./emailHash.mjs";
import { isUuid, loadProfile } from "./userStore.mjs";
import { familyStore } from "./familyStore.mjs";
import { sessionFromAgentToken } from "./agentToken.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = process.env.QUIZGATE_AUTH_DIR || join(__dirname, "../.data/auth");
const OTP_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** Trusted-computer sessions: no wall-clock expiry (Sign out still revokes locally + file delete). */
const REMEMBER_SESSION = true;

function ensureDir(sub) {
  const d = join(AUTH_DIR, sub);
  mkdirSync(d, { recursive: true });
  return d;
}

function hashOtp(code) {
  return createHash("sha256").update(String(code)).digest("hex");
}

function safeEqualHex(a, b) {
  try {
    const ab = Buffer.from(String(a), "hex");
    const bb = Buffer.from(String(b), "hex");
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  } catch {
    return false;
  }
}

export function getAdminEmailHash(uuid) {
  return familyStore()?.install(String(uuid || "").toLowerCase())?.email_hash || loadProfile(uuid)?.admin?.email_hash || null;
}

export function isHumanAdminEnabled(uuid) {
  const profile = loadProfile(uuid);
  return Boolean(profile?.admin?.human_enabled && profile?.admin?.email_hash);
}

export function isAiRemoteEnabled(uuid) {
  const profile = loadProfile(uuid);
  if (profile?.admin?.ai_enabled === false) return false;
  return Boolean(profile?.admin?.ai_enabled || profile?.remote_ai);
}

/**
 * Start 2FA: UUID + email must match tip hash. Sends email if SMTP configured.
 */
export async function requestOtp(uuid, email, sendOtp = sendTwoFactorEmail, otpId = randomBytes(16).toString("hex")) {
  if (!isUuid(uuid)) return { ok: false, error: "invalid_uuid", status: 400 };
  const norm = normalizeEmail(email);
  if (!norm.includes("@")) return { ok: false, error: "invalid_email", status: 400 };

  const stored = getAdminEmailHash(uuid);
  if (!stored) {
    // Anti-enumeration: same generic error
    return { ok: false, error: "auth_failed", status: 401 };
  }
  if (!emailMatchesHash(norm, uuid, stored)) {
    return { ok: false, error: "auth_failed", status: 401 };
  }
  if (!smtpConfigured()) {
    return { ok: false, error: "smtp_not_configured", status: 503 };
  }

  const code = generateOtp();
  try {
    await sendOtp(norm, code, { uuidHint: uuid });
  } catch {
    return { ok: false, error: "otp_delivery_failed", status: 502 };
  }
  const id = otpId;
  const rec = {
    id,
    uuid: uuid.toLowerCase(),
    email_norm: norm,
    code_hash: hashOtp(code),
    expires_at_ms: Date.now() + OTP_TTL_MS,
    created_at_ms: Date.now(),
    attempts: 0,
  };
  writeFileSync(join(ensureDir("otp"), `${id}.json`), JSON.stringify(rec));
  return { ok: true, otp_id: id, expires_in_s: Math.floor(OTP_TTL_MS / 1000) };
}

/**
 * @param {string} otpId
 * @param {string} code
 * @param {{ remember?: boolean }} [opts] remember=true → no expiry (trusted computer)
 */
export function verifyOtp(otpId, code, opts = {}) {
  if (typeof otpId !== "string" || !/^[a-f0-9]{32}$/.test(otpId)) {
    return { ok: false, error: "auth_failed", status: 401 };
  }
  const fp = join(ensureDir("otp"), `${otpId}.json`);
  if (!existsSync(fp)) return { ok: false, error: "auth_failed", status: 401 };
  const rec = JSON.parse(readFileSync(fp, "utf8"));
  if (Date.now() > rec.expires_at_ms) {
    try {
      unlinkSync(fp);
    } catch {
      /* */
    }
    return { ok: false, error: "otp_expired", status: 401 };
  }
  if ((rec.attempts || 0) >= 5) return { ok: false, error: "auth_failed", status: 401 };
  if (!safeEqualHex(rec.code_hash, hashOtp(code))) {
    rec.attempts = (rec.attempts || 0) + 1;
    writeFileSync(fp, JSON.stringify(rec));
    return { ok: false, error: "auth_failed", status: 401 };
  }
  try {
    unlinkSync(fp);
  } catch {
    /* */
  }
  const remember = Boolean(opts.remember) && REMEMBER_SESSION;
  return issueSession(rec.uuid, rec.email_norm, { remember });
}

export function issueSession(uuid, emailNorm, { remember = false, recoveryEmail } = {}) {
  const token = randomBytes(32).toString("hex");
  const session = {
    token,
    uuid: String(uuid).toLowerCase(),
    email_norm: emailNorm,
    created_at_ms: Date.now(),
    persistent: Boolean(remember),
    ...(recoveryEmail ? { recovered_email: recoveryEmail } : {}),
  };
  if (remember) {
    // No expires_at_ms — survives purge until Sign out deletes the file (client clears token).
    session.expires_at_ms = null;
  } else {
    session.expires_at_ms = Date.now() + SESSION_TTL_MS;
  }
  writeFileSync(join(ensureDir("sessions"), `${token}.json`), JSON.stringify(session));
  return {
    ok: true,
    token,
    user_uuid: session.uuid,
    persistent: session.persistent,
    expires_in_s: remember ? null : Math.floor(SESSION_TTL_MS / 1000),
  };
}

function sessionExpired(session) {
  if (!session) return true;
  if (session.persistent) return false;
  if (session.expires_at_ms == null) return false;
  return Date.now() > session.expires_at_ms;
}

export function sessionFromAuthHeader(header) {
  if (!header || !String(header).startsWith("Bearer ")) return null;
  const agent = sessionFromAgentToken(header);
  if (agent) return agent;
  const token = String(header).slice(7).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const fp = join(ensureDir("sessions"), `${token}.json`);
  if (!existsSync(fp)) return null;
  try {
    const session = JSON.parse(readFileSync(fp, "utf8"));
    if (sessionExpired(session)) {
      try {
        unlinkSync(fp);
      } catch {
        /* */
      }
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function revokeSessionsForEmail(email) {
  const dir = ensureDir("sessions");
  for (const file of readdirSync(dir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
    const path = join(dir, file);
    try {
      if (JSON.parse(readFileSync(path, "utf8")).email_norm === email) unlinkSync(path);
    } catch (error) {
      if (!(error instanceof SyntaxError) && error.code !== "ENOENT") throw error;
    }
  }
}

export function requireSessionForUuid(header, uuid) {
  const session = sessionFromAuthHeader(header);
  if (!session) return { ok: false, error: "unauthorized", status: 401 };
  if (String(session.uuid).toLowerCase() !== String(uuid).toLowerCase()) {
    return { ok: false, error: "forbidden", status: 403 };
  }
  return { ok: true, session };
}

/** Upgrade the current Bearer session to a persistent (no-expiry) trusted-computer session. */
export function persistSession(header) {
  const session = sessionFromAuthHeader(header);
  if (!session) return { ok: false, error: "unauthorized", status: 401 };
  if (session.persistent) {
    return { ok: true, persistent: true, already: true };
  }
  const fp = join(ensureDir("sessions"), `${session.token}.json`);
  session.persistent = true;
  session.expires_at_ms = null;
  session.persisted_at_ms = Date.now();
  writeFileSync(fp, JSON.stringify(session));
  return { ok: true, persistent: true, already: false };
}

/** Revoke the Bearer session file (Sign out). */
export function revokeSession(header) {
  if (!header || !String(header).startsWith("Bearer ")) {
    return { ok: true };
  }
  const token = String(header).slice(7).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) return { ok: true };
  const fp = join(ensureDir("sessions"), `${token}.json`);
  try {
    if (existsSync(fp)) unlinkSync(fp);
  } catch {
    /* */
  }
  return { ok: true };
}

export function purgeExpiredAuth() {
  for (const sub of ["otp", "sessions"]) {
    const dir = ensureDir(sub);
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".json")) continue;
      try {
        const rec = JSON.parse(readFileSync(join(dir, name), "utf8"));
        if (sub === "sessions" && (rec.persistent || rec.expires_at_ms == null)) {
          continue;
        }
        if (rec.expires_at_ms && Date.now() > rec.expires_at_ms) {
          unlinkSync(join(dir, name));
        }
      } catch {
        /* */
      }
    }
  }
}
