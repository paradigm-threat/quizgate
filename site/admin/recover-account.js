import { clearTrustedSession } from "./trustedStore.js";

const get = (name) => document.getElementById(name);
const status = get("message");
const fragment = new URLSearchParams(location.hash.slice(1));
const purpose = ["enroll", "login", "login-key"].find((name) => fragment.has(name));
const token = purpose ? fragment.get(purpose) : null;
if (token) history.replaceState(null, "", location.pathname);
let keyChallenge;
let challengeUrl;
let busy = false;

async function post(action, body) {
  const reply = await fetch("https://api.quizgate.app/v1/family/recovery/" + action, {
    method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!reply.ok) throw new Error(reply.status === 429 ? "slow"
    : reply.status === 404 || reply.status === 409 ? "expired" : "failed");
  return reply.json();
}

function run(element, action) {
  element.addEventListener(element.tagName === "FORM" ? "submit" : "click", async (event) => {
    event.preventDefault();
    if (busy) return;
    const button = event.submitter || element;
    busy = true;
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      status.textContent = {
        slow: "Too many attempts. Wait a few minutes before trying again.",
        expired: "This request has expired. Start another recovery request.",
      }[error.message] || "QuizGate could not complete that step. Check your details and try again.";
    } finally {
      busy = false;
      button.disabled = false;
    }
  });
}

if (token) {
  get("start").hidden = true;
  get("finish").hidden = false;
  get("finish").textContent = purpose === "enroll" ? "Verify backup email" : "Sign in to QuizGate";
  run(get("finish"), async () => {
    const result = await post("finish", { purpose, token });
    if (result.state === "backup_verified") {
      get("finish").hidden = true;
      status.textContent = "Backup email verified.";
      return;
    }
    await clearTrustedSession();
    localStorage.setItem("quizgate_admin_token", result.token);
    localStorage.setItem("quizgate_admin_uuid", result.user_uuid);
    localStorage.removeItem("quizgate_admin_persist");
    location.assign("/account");
  });
} else {
  run(get("email-form"), async () => {
    await post("begin", { email: get("backup").value.trim() });
    status.textContent = "If that address is a verified backup, QuizGate will email a recovery link.";
  });
  run(get("key-form"), async () => {
    const data = await post("begin-key", { email: get("primary").value.trim(), recovery_email: get("new-email").value.trim() });
    keyChallenge = data.token;
    if (challengeUrl) URL.revokeObjectURL(challengeUrl);
    challengeUrl = URL.createObjectURL(new Blob([data.challenge], { type: "text/plain" }));
    get("challenge").href = challengeUrl;
    get("signature-form").hidden = false;
    get("challenge").focus();
  });
  run(get("signature-form"), async () => {
    await post("prove-key", { token: keyChallenge, signature: get("signature").value });
    get("signature").value = "";
    get("signature-form").hidden = true;
    status.textContent = "Open the recovery link sent to the email you entered.";
  });
}
