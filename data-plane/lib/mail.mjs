import { randomInt } from "node:crypto";
/**
 * Outbound mail via Gmail SMTP (clevertreellc@gmail.com + App Password).
 * Secrets from env — never commit. See docs/EMAIL.md.
 */
import { createTransport } from "nodemailer";
import { readFileSync, existsSync } from "node:fs";

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    // root-only EnvironmentFile may be unreadable to the service user —
    // systemd already injected vars; skip quietly.
    return;
  }
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].replace(/^["']|["']$/g, "");
    if (process.env[key] == null || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

/** Load local then server secret files if present. */
export function loadSmtpEnv() {
  const home = process.env.HOME || "";
  if (home) loadEnvFile(`${home}/.config/quizgate/smtp.env`);
  loadEnvFile("/etc/quizgate/smtp.env");
}

export function smtpConfigured() {
  loadSmtpEnv();
  return Boolean(
    process.env.QUIZGATE_SMTP_USER &&
      process.env.QUIZGATE_SMTP_PASS &&
      process.env.QUIZGATE_SMTP_PASS !== "PASTE_APP_PASSWORD_HERE" &&
      process.env.QUIZGATE_SMTP_PASS !== "PASSWORD_NEEDED",
  );
}

function transporter() {
  loadSmtpEnv();
  if (!smtpConfigured()) {
    throw new Error(
      "SMTP not configured — set QUIZGATE_SMTP_* or see docs/EMAIL.md",
    );
  }
  return createTransport({
    host: process.env.QUIZGATE_SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.QUIZGATE_SMTP_PORT || 587),
    secure: false,
    requireTLS: true,
    auth: {
      user: process.env.QUIZGATE_SMTP_USER,
      pass: process.env.QUIZGATE_SMTP_PASS,
    },
  });
}

/**
 * @param {{ to: string, subject: string, text: string, html?: string }} msg
 */
export async function sendMail(msg) {
  const from =
    process.env.QUIZGATE_SMTP_FROM ||
    `QuizGate <${process.env.QUIZGATE_SMTP_USER}>`;
  const info = await transporter().sendMail({
    from,
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  });
  return { messageId: info.messageId, accepted: info.accepted };
}

/** 6-digit code for 2FA — caller stores hash + expiry, not this plaintext. */
export function generateOtp() {
  return String(randomInt(100000, 1000000));
}

export async function sendTwoFactorEmail(to, code, { uuidHint, purpose, previousLabel, newLabel, learnerNumber } = {}) {
  if (purpose === "device_transfer") {
    const action = previousLabel ? `Replace ${previousLabel} with ${newLabel}` : `Add ${newLabel}`;
    const learner = learnerNumber ? `Learner ${learnerNumber}` : "a new learner";
    return sendMail({ to, subject: "Confirm a QuizGate device change",
      text: `${action} for ${learner}.

Confirmation code: ${code}

This code expires within 10 minutes. If you did not request this change, ignore this email.` });
  }
  const short = uuidHint
    ? ` for device …${String(uuidHint).slice(-4)}`
    : "";
  const text = [
    `Your QuizGate verification code${short} is: ${code}`,
    "",
    "It expires in 10 minutes. If you did not request this, ignore this email.",
    "",
    "— QuizGate (Clevertree)",
  ].join("\n");
  return sendMail({
    to,
    subject: "QuizGate verification code",
    text,
  });
}

export async function sendTransferApprovalEmail(to, approvalUrl, { previousLabel, newLabel, learnerNumber } = {}) {
  const action = previousLabel ? `Replace ${previousLabel} with ${newLabel}` : `Add ${newLabel}`;
  const learner = learnerNumber ? `Learner ${learnerNumber}` : "a new learner";
  return sendMail({ to, subject: "Review your QuizGate tablet move",
    text: [
      `${action} for ${learner}.`, "",
      "Open this QuizGate page to review and approve the move:", approvalUrl, "",
      "Opening the page does not approve the move. The link expires within 10 minutes.",
      "If you did not request this change, you can ignore this email.",
    ].join("\n") });
}

/**
 * Sent once parent email is registered (after tip commit of email_hash).
 * Includes UUID + admin URL so parents can finish web sign-in easily.
 */
export async function sendParentRegisteredEmail(to, { uuid, transfer } = {}) {
  const adminUrl = "https://admin.quizgate.app";
  const id = String(uuid || "").toLowerCase();
  const text = [
    transfer ? "A new QuizGate installation was confirmed for your account." : "QuizGate parent admin is ready for this tablet.",
    "",
    "You (or someone using this email) enabled remote management in the QuizGate app.",
    "",
    "Device UUID (keep this — you need it to sign in):",
    id || "(missing)",
    "",
    "Open Parent Admin:",
    adminUrl,
    "",
    "Sign in with this email and the UUID above. We will email a one-time code.",
    "",
    "There is no account directory — only people who know the UUID and this email can request a code.",
    "To stop sharing, turn off remote management in QuizGate on the tablet (Parents / Setup).",
    "",
    "If you did not set this up, you can ignore this message.",
    "",
    "— QuizGate (Clevertree)",
  ].join("\n");
  const html = [
    "<p><strong>QuizGate parent admin is ready for this tablet.</strong></p>",
    "<p>You (or someone using this email) enabled remote management in the QuizGate app.</p>",
    "<p><strong>Device UUID</strong> (keep this — you need it to sign in):</p>",
    `<p style="font-family:monospace;font-size:14px;word-break:break-all">${id || "(missing)"}</p>`,
    `<p><a href="${adminUrl}">Open Parent Admin</a></p>`,
    "<p>Sign in with this email and the UUID above. We will email a one-time code.</p>",
    "<p>There is no account directory. To stop sharing, turn off remote management in QuizGate on the tablet (Parents / Setup).</p>",
    "<p style=\"color:#52635d;font-size:13px\">If you did not set this up, you can ignore this message.</p>",
    "<p>— QuizGate (Clevertree)</p>",
  ].join("\n");
  return sendMail({
    to,
    subject: "QuizGate: parent admin ready for your tablet",
    text,
    html,
  });
}
