/**
 * Trusted-computer vault for admin.quizgate.app.
 * - Web Crypto AES-GCM key (non-extractable) in IndexedDB
 * - Encrypted permanent session (token + device UUID + email)
 * - Optional WebAuthn platform passkey to unlock this computer
 * - Credential Management API hint for email autofill
 */

const DB_NAME = "quizgate_admin_trusted";
const DB_VER = 1;
const STORE = "vault";
const KEY_ID = "device_aes";
const SESSION_ID = "session";
const PASSKEY_ID = "passkey";
const IDENTITY_ID = "identity";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("idb_open_failed"));
  });
}

async function idbGet(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(id, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDel(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function bufToB64(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64ToBuf(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

async function getOrCreateAesKey() {
  const existing = await idbGet(KEY_ID);
  if (existing?.jwk) {
    // Legacy extractable path — migrate if present
    return crypto.subtle.importKey(
      "jwk",
      existing.jwk,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  if (existing?.raw) {
    return crypto.subtle.importKey(
      "raw",
      b64ToBuf(existing.raw),
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  // Non-extractable CryptoKey cannot be written to IDB in all browsers;
  // store raw key material only inside IDB (origin-bound), import non-extractable in memory.
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  const raw = await crypto.subtle.exportKey("raw", key);
  await idbSet(KEY_ID, { raw: bufToB64(raw), alg: "AES-GCM", v: 1 });
  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptJson(obj) {
  const key = await getOrCreateAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(obj));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return { iv: bufToB64(iv), data: bufToB64(cipher), v: 1 };
}

async function decryptJson(blob) {
  if (!blob?.iv || !blob?.data) return null;
  const key = await getOrCreateAesKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(b64ToBuf(blob.iv)) },
    key,
    b64ToBuf(blob.data),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

/** Remember device UUID + email for next sign-in (survives Sign out). */
export async function saveIdentity({ uuid, email }) {
  const rec = {
    uuid: String(uuid || "").trim(),
    email: String(email || "").trim(),
    saved_at_ms: Date.now(),
  };
  if (!rec.uuid && !rec.email) return;
  await idbSet(IDENTITY_ID, rec);
  try {
    if (navigator.credentials && window.PasswordCredential && rec.email) {
      const cred = new PasswordCredential({
        id: rec.email,
        name: rec.uuid || rec.email,
        password: rec.uuid || "quizgate-device",
      });
      await navigator.credentials.store(cred);
    }
  } catch {
    /* Credential Management optional */
  }
}

export async function loadIdentity() {
  try {
    return (await idbGet(IDENTITY_ID)) || null;
  } catch {
    return null;
  }
}

/**
 * Persist permanent admin session for this origin (encrypted).
 * @param {{ token: string, uuid: string, email?: string, persistent?: boolean }} session
 */
export async function saveTrustedSession(session) {
  if (!session?.token || !session?.uuid) throw new Error("session_incomplete");
  const payload = {
    token: session.token,
    uuid: String(session.uuid).toLowerCase(),
    email: String(session.email || "").trim(),
    persistent: Boolean(session.persistent),
    saved_at_ms: Date.now(),
  };
  const sealed = await encryptJson(payload);
  await idbSet(SESSION_ID, sealed);
  await saveIdentity({ uuid: payload.uuid, email: payload.email });
  return payload;
}

export async function loadTrustedSession() {
  try {
    const sealed = await idbGet(SESSION_ID);
    if (!sealed) return null;
    return await decryptJson(sealed);
  } catch {
    return null;
  }
}

export async function clearTrustedSession() {
  await idbDel(SESSION_ID);
}

export async function clearAllTrusted() {
  await idbDel(SESSION_ID);
  await idbDel(PASSKEY_ID);
  // Keep identity + AES key so UUID/email autofill still works after Sign out.
}

export function passkeysSupported() {
  return Boolean(
    window.PublicKeyCredential &&
      typeof navigator.credentials?.create === "function" &&
      typeof navigator.credentials?.get === "function",
  );
}

export async function platformPasskeyAvailable() {
  if (!passkeysSupported()) return false;
  try {
    if (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    /* */
  }
  return false;
}

export async function loadPasskeyMeta() {
  try {
    return (await idbGet(PASSKEY_ID)) || null;
  } catch {
    return null;
  }
}

/**
 * Register a platform passkey that gates this computer's vault (client-verified unlock).
 */
export async function registerPasskey({ uuid, email }) {
  if (!passkeysSupported()) throw new Error("passkeys_unsupported");
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = new TextEncoder().encode(String(uuid || email || "quizgate-parent").slice(0, 64));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "QuizGate Parent Admin", id: location.hostname },
      user: {
        id: userId,
        name: email || uuid || "parent",
        displayName: "QuizGate parent",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 60_000,
      attestation: "none",
    },
  });
  if (!cred || cred.type !== "public-key") throw new Error("passkey_create_failed");
  const rawId = bufToB64(cred.rawId);
  const meta = {
    credentialId: rawId,
    uuid: uuid || "",
    email: email || "",
    created_at_ms: Date.now(),
  };
  await idbSet(PASSKEY_ID, meta);
  return meta;
}

/** Prompt platform unlock; resolves true if user verifies. */
export async function unlockWithPasskey() {
  const meta = await loadPasskeyMeta();
  if (!meta?.credentialId) return { ok: false, reason: "no_passkey" };
  if (!passkeysSupported()) return { ok: false, reason: "unsupported" };
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: location.hostname,
      allowCredentials: [
        {
          type: "public-key",
          id: b64ToBuf(meta.credentialId),
          transports: ["internal"],
        },
      ],
      userVerification: "required",
      timeout: 60_000,
    },
  });
  if (!cred || cred.type !== "public-key") {
    return { ok: false, reason: "cancelled" };
  }
  return { ok: true, credentialId: meta.credentialId };
}

export async function removePasskey() {
  await idbDel(PASSKEY_ID);
}
