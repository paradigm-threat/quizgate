import { randomBytes } from "node:crypto";
import { issueSession, revokeSessionsForEmail } from "./adminAuth.mjs";
import { normalizeEmail } from "./emailHash.mjs";
import { familyError } from "./familyStore.mjs";
import { sendMail } from "./mail.mjs";
import { parentPublicKey, recoverySignatureNamespace, verifyParentRecoverySignature } from "./parentSigning.mjs";

const tenMinutes = 600_000;

function recoveryAddress(value) {
  if (typeof value !== "string" || value.length > 254) return null;
  const address = normalizeEmail(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : null;
}

async function deliver(address, purpose, token, mail) {
  const link = `https://admin.quizgate.app/recover-account#${purpose}=${token}`;
  const enrolling = purpose === "enroll";
  await mail({
    to: address,
    subject: enrolling ? "Verify your QuizGate backup email" : "Recover your QuizGate account",
    text: [
      enrolling ? "Open QuizGate to verify this backup email." : "Open QuizGate to sign in using your recovery request.",
      "", link, "", "This link expires in 10 minutes. Ignore it if you did not make the request.",
    ].join("\n"),
  });
}

export function createFamilyRecovery({ mail = sendMail, signIn = issueSession, revoke = revokeSessionsForEmail,
  now = Date.now } = {}) {
  return async (db, method, action, body, ip, authenticate) => {
    const limited = (subject, max) => {
      if (!db.rateLimit("recovery:" + subject, max, tenMinutes)) throw familyError(429, "rate_limited");
    };
    if (method === "POST" && action === "begin") {
      limited("begin-ip:" + ip, 20);
      const backup = recoveryAddress(body.email);
      if (backup) {
        limited("begin-email:" + backup, 5);
        const contact = db.recoveryContact(backup);
        if (contact) setImmediate(() => {
          void Promise.resolve().then(() => {
            const token = db.issueRecoveryToken(contact.parent, "login", contact);
            return deliver(backup, "login", token, mail);
          }).catch(() => {});
        });
      }
      return {};
    }
    if (method === "POST" && action === "begin-key") {
      limited("key-ip:" + ip, 15);
      const email = recoveryAddress(body.email);
      const backup = recoveryAddress(body.recovery_email);
      const parent = email && db.account(email);
      if (email) limited("key-email:" + email, 5);
      const key = parent && db.recoveryOverview(parent).public_key;
      const challenge = "QuizGate account recovery " + randomBytes(32).toString("hex");
      const token = key && backup
        ? db.issueRecoveryToken(parent, "key", { email, backup, key, challenge })
        : randomBytes(230).toString("base64url");
      return { token, challenge, namespace: recoverySignatureNamespace };
    }
    if (method === "POST" && action === "prove-key") {
      limited("prove-key-ip:" + ip, 10);
      const data = db.finishRecoveryToken(body.token, "key", (proof) => {
        if (db.recoveryOverview(proof.parent).public_key !== proof.key ||
            !verifyParentRecoverySignature(proof.key, proof.challenge, body.signature)) {
          throw familyError(401, "invalid_signature");
        }
        return proof;
      });
      const token = db.issueRecoveryToken(data.parent, "login-key", { primary: data.email, backup: data.backup, key: data.key });
      await deliver(data.backup, "login-key", token, mail);
      return {};
    }
    if (method === "POST" && action === "finish") {
      limited("finish-ip:" + ip, 30);
      const purpose = body.purpose;
      if (!["enroll", "login", "login-key"].includes(purpose)) throw familyError(400, "invalid_recovery");
      const outcome = db.finishRecoveryToken(body.token, purpose, (data) => {
        if (purpose === "enroll") {
          db.saveRecoveryContact(data.parent, data.primary, data.backup);
          return null;
        }
        if (purpose === "login" && db.recoveryContact(data.backup)?.parent !== data.parent) {
          throw familyError(404, "invalid_link");
        }
        if (purpose === "login-key" && db.recoveryOverview(data.parent).public_key !== data.key) {
          throw familyError(404, "invalid_link");
        }
        const uuid = db.signInDevice(data.primary);
        if (!uuid) throw familyError(404, "invalid_link");
        db.revokeUnfinishedTransfers(data.parent);
        return { ...data, uuid };
      });
      if (!outcome) return { state: "backup_verified" };
      revoke(outcome.primary);
      return { state: "signed_in", ...signIn(outcome.uuid, outcome.primary, { recoveryEmail: outcome.backup }) };
    }

    const { email, authenticatedAt, recovered } = authenticate();
    const parent = db.account(email);
    if (!parent) throw familyError(409, "claim_required");
    if (method === "GET" && action === "status") return db.recoveryOverview(parent);
    if (method !== "POST" || !["enroll", "signing-key", "remove"].includes(action)) throw familyError(404, "not_found");
    if (recovered || !Number.isFinite(authenticatedAt) || now() - authenticatedAt > tenMinutes) {
      throw familyError(401, "fresh_signin_required");
    }
    limited("settings:" + parent, 10);
    if (action === "signing-key") {
      const key = parentPublicKey(body.public_key);
      if (!key) throw familyError(400, "invalid_signing_key");
      db.saveSigningKey(parent, key);
    } else if (action === "remove") {
      if (!["email", "signing-key"].includes(body.method)) throw familyError(400, "invalid_recovery");
      db.removeRecoveryMethod(parent, body.method);
    } else {
      const backup = recoveryAddress(body.email);
      if (!backup || backup === email) throw familyError(400, "invalid_recovery_contact");
      const token = db.issueRecoveryToken(parent, "enroll", { primary: email, backup });
      try {
        await deliver(backup, "enroll", token, mail);
      } catch {
        throw familyError(503, "confirmation_email_unavailable");
      }
      return { state: "check_backup_email" };
    }
    return db.recoveryOverview(parent);
  };
}
