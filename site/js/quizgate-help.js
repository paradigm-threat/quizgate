import { quizgateApi, reviewApi } from "./review-public.js";

if (!document.querySelector("link[href='/css/review.css']")) {
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/css/review.css";
  document.head.append(style);
}

const launcher = document.createElement("button");
launcher.className = "help-launch";
launcher.type = "button";
launcher.textContent = "Help chat";
launcher.setAttribute("aria-haspopup", "dialog");

const panel = document.createElement("dialog");
panel.className = "help-room";
panel.setAttribute("aria-labelledby", "quizgate-help-title");
panel.innerHTML = `
  <header><h2 id="quizgate-help-title">QuizGate help</h2>
    <button type="button" id="help-full" aria-pressed="false">Fullscreen</button>
    <button type="button" id="help-close">Close</button>
  </header>
  <nav aria-label="Help topics">
    <a href="/support#feedback">Suggest a change</a>
    <a href="/review">Curriculum review</a>
    <a id="help-apply" href="/review">Apply to review</a>
  </nav>
  <p id="help-topic"></p>
  <p>Messages are public. Leave out contact details and learner information.</p>
  <p id="help-status" role="status"></p>
  <ol id="help-messages" aria-label="Recent IRC messages" tabindex="0"></ol>
  <section id="help-attest" hidden>
    <p>Adults can post as guests. This browser remembers your answer.</p>
    <button type="button" id="help-confirm">I am 18 or older</button>
  </section>
  <form id="help-compose" hidden>
    <label for="help-text">Message</label>
    <textarea id="help-text" rows="2" maxlength="320" required></textarea>
    <button type="submit">Send to IRC</button>
  </form>`;
document.body.append(launcher, panel);

const el = (id) => panel.querySelector(`#${id}`);
const status = el("help-status");
const messages = el("help-messages");
const compose = el("help-compose");
const storageKey = "quizgate-help-adult";
let confirmed = false;
try { confirmed = localStorage.getItem(storageKey) === "1"; } catch {}
let token = "";
let poll;
let restoreFocus;
let lastIds = "";
let opening = 0;
let postingAvailable = false;
const helpText = {
  help: "Ask the community about QuizGate, setup, or using a curriculum.",
  feedback: "Discuss feedback with the community. Use Suggest a change for a tracked report.",
  review: "Ask about curriculum review. Apply privately from the Review area.",
};

async function api(path, body) {
  const headers = body ? { "Content-Type": "application/json" } : {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${quizgateApi}/v1/help/${path}`, {
    method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body), cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) {
    const error = new Error(String(data.error || "help_unavailable").replaceAll("_", " ") + ".");
    error.status = res.status;
    throw error;
  }
  return data;
}

function updateCompose() {
  compose.hidden = !postingAvailable || !confirmed;
  el("help-attest").hidden = !postingAvailable || confirmed;
}

async function refresh() {
  const attempt = opening;
  try {
    const data = await api("messages");
    if (!panel.open || attempt !== opening) return;
    postingAvailable = data.postingAvailable;
    updateCompose();
    const ids = data.messages.map((message) => message.id).join(",");
    if (ids !== lastIds) {
      lastIds = ids;
      const atEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 30;
      const previousTop = messages.scrollTop;
      const rows = data.messages.map((message) => {
        const item = document.createElement("li");
        const nick = document.createElement("strong");
        nick.textContent = message.nick;
        item.append(nick, document.createTextNode(` ${message.text} `));
        const report = document.createElement("a");
        report.textContent = "Report";
        report.setAttribute("aria-label", `Report message by ${message.nick}`);
        report.href = `/support?kind=suggestion&chat_message=${encodeURIComponent(message.id)}#feedback`;
        item.append(report);
        return item;
      });
      if (!messages.contains(document.activeElement)) {
        messages.replaceChildren(...rows);
        messages.scrollTop = atEnd ? messages.scrollHeight : previousTop;
      } else {
        lastIds = "";
      }
    }
    if (!postingAvailable) status.textContent = "IRC posting is currently unavailable.";
    else if (["Connecting to help chat…", "IRC posting is currently unavailable.",
      "Help chat is temporarily unavailable.", "No recent messages."].includes(status.textContent)) {
      status.textContent = data.messages.length ? "" : "No recent messages.";
    }
  } catch {
    if (panel.open && attempt === opening) {
      postingAvailable = false;
      updateCompose();
      status.textContent = "Help chat is temporarily unavailable.";
    }
  }
}

function open(topic, source) {
  if (panel.open) return;
  restoreFocus = source;
  el("help-topic").textContent = helpText[topic] || helpText.help;
  status.textContent = "Connecting to help chat…";
  opening += 1;
  panel.showModal();
  el("help-close").focus();
  refresh();
  poll = setInterval(refresh, 8000);
  reviewApi("status").then((data) => {
    if (data.applicationEmail) {
      el("help-apply").href = `mailto:${data.applicationEmail}?subject=QuizGate%20reviewer%20access`;
    }
  }).catch(() => {});
}

launcher.addEventListener("click", () => open("help", launcher));
document.addEventListener("click", (event) => {
  const link = event.target.closest("[data-quizgate-help]");
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  // Keep the age preference on the public QuizGate origin across Admin and other hosts.
  if (location.hostname === "admin.quizgate.app") return;
  event.preventDefault();
  open(link.dataset.quizgateHelp, link);
});
el("help-close").addEventListener("click", () => panel.close());
el("help-full").addEventListener("click", () => {
  const full = panel.dataset.fullscreen !== "true";
  panel.dataset.fullscreen = String(full);
  el("help-full").setAttribute("aria-pressed", String(full));
  el("help-full").textContent = full ? "Exit fullscreen" : "Fullscreen";
});
panel.addEventListener("close", () => {
  clearInterval(poll);
  restoreFocus?.focus();
});
el("help-confirm").addEventListener("click", () => {
  confirmed = true;
  try { localStorage.setItem(storageKey, "1"); } catch {}
  updateCompose();
  el("help-text").focus();
});
compose.addEventListener("submit", async (event) => {
  event.preventDefault();
  const field = el("help-text");
  const text = field.value.trim();
  const send = compose.querySelector("button");
  if (!confirmed || !text || send.disabled) return;
  send.disabled = true;
  try {
    if (!token) token = (await api("attest", { adult: true })).token;
    try { await api("messages", { text }); }
    catch (error) {
      if (error.status !== 401) throw error;
      token = (await api("attest", { adult: true })).token;
      await api("messages", { text });
    }
    field.value = "";
    status.textContent = "Message sent to IRC.";
    refresh();
  } catch (error) { status.textContent = error.message; }
  finally { send.disabled = false; field.focus(); }
});
if (location.hostname === "admin.quizgate.app") {
  const publicLink = document.createElement("a");
  publicLink.className = "help-launch";
  publicLink.href = "https://quizgate.app/#help";
  publicLink.textContent = "Help chat";
  launcher.replaceWith(publicLink);
} else if (location.hash === "#help") open("help", launcher);
