import { reviewApi, reviewSummary } from "./review-public.js";

const byId = (id) => document.getElementById(id);
const packSelect = byId("review-pack");
const versionSelect = byId("review-version");
const sessionStatus = byId("review-session-status");
const history = byId("review-history");
const more = byId("review-more");
const params = new URLSearchParams(location.search);
let token = "";
let catalog = [];
let next = null;
let historyRequest = 0;

function option(select, value, title) {
  select.add(new Option(title, value));
}

function catalogLink() {
  const pack = packSelect.value;
  const version = versionSelect.value;
  const link = byId("review-open-pack");
  link.href = pack ? `/curricula/${encodeURIComponent(pack)}${version ? `?version=${encodeURIComponent(version)}` : ""}` : "/curricula";
  link.textContent = pack ? "Open selected curriculum" : "Open curriculum catalog";
}

async function loadVersions() {
  versionSelect.length = 1;
  const pack = packSelect.value;
  if (!pack) return;
  const active = catalog.find((row) => row.id === pack);
  let versions = active ? [active.version] : [];
  try { versions = (await reviewApi(`versions?pack=${encodeURIComponent(pack)}`)).versions; } catch {}
  if (pack !== packSelect.value) return;
  for (const version of versions) option(versionSelect, String(version), `Version ${version}`);
  if (versions.includes(Number(params.get("version")))) versionSelect.value = params.get("version");
}

async function loadHistory(append = false) {
  const request = ++historyRequest;
  const query = new URLSearchParams({
    pack: packSelect.value, version: versionSelect.value, offset: append ? next : "0",
  });
  more.hidden = true;
  if (!append) history.replaceChildren();
  const status = byId("review-history-status");
  status.textContent = "Loading reviews…";
  try {
    const data = await reviewApi(`history?${query}`);
    if (request !== historyRequest) return;
    for (const review of data.reviews) {
      const li = document.createElement("li");
      li.textContent = reviewSummary(review, true);
      history.append(li);
    }
    next = data.next;
    more.hidden = next == null;
    status.textContent = history.children.length ? "" : "No human reviews recorded for this selection.";
  } catch (error) {
    if (request === historyRequest) status.textContent = error.message;
  }
}

packSelect.addEventListener("change", async () => {
  params.delete("version");
  await loadVersions();
  catalogLink();
  loadHistory();
});
versionSelect.addEventListener("change", () => { catalogLink(); loadHistory(); });
more.addEventListener("click", () => loadHistory(true));

async function initialize() {
  try {
    const index = await fetch("/curricula/index.json");
    if (!index.ok) throw new Error("Catalog unavailable.");
    catalog = (await index.json()).curricula;
    for (const row of catalog) option(packSelect, row.id, row.title);
    if (catalog.some((row) => row.id === params.get("pack"))) packSelect.value = params.get("pack");
    if (params.get("question")) byId("review-record").elements.question.value = params.get("question");
    await loadVersions();
    catalogLink();
  } catch {
    byId("review-history-status").textContent = "The curriculum list could not load.";
  }
  loadHistory();
  const application = byId("review-application");
  try {
    const data = await reviewApi("status");
    application.replaceChildren();
    if (data.applicationEmail) {
      const link = document.createElement("a");
      link.href = `mailto:${data.applicationEmail}?subject=QuizGate%20reviewer%20access`;
      link.textContent = `Email ${data.applicationEmail} to apply`;
      application.append(link);
      byId("review-email").hidden = false;
    } else application.textContent = "Reviewer applications are not open yet.";
  } catch { application.textContent = "Application status is unavailable."; }
}

byId("review-login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = byId("review-key");
  const candidate = key.value.trim();
  key.value = "";
  try {
    const session = await reviewApi("session", { token: candidate });
    token = candidate;
    byId("review-login").hidden = true;
    byId("review-logout").hidden = false;
    byId("review-record").hidden = session.role !== "reviewer";
    byId("review-owner").hidden = session.role !== "owner";
    sessionStatus.textContent = session.role === "owner" ? "Owner workspace open." : `Signed in as ${session.displayName}.`;
    sessionStatus.focus();
    if (session.role === "owner") loadQueue();
  } catch (error) { sessionStatus.textContent = error.message; }
});
byId("review-logout").addEventListener("click", () => {
  token = "";
  byId("review-login").hidden = false;
  byId("review-logout").hidden = true;
  byId("review-record").hidden = true;
  byId("review-owner").hidden = true;
  byId("review-issued").hidden = true;
  byId("review-issued-key").value = "";
  byId("review-queue").replaceChildren();
  byId("review-key").focus();
  sessionStatus.textContent = "Workspace closed.";
});

byId("review-record").addEventListener("submit", async (event) => {
  event.preventDefault();
  const pack = packSelect.value;
  const version = Number(versionSelect.value);
  if (!pack || !version) {
    sessionStatus.textContent = "Choose a curriculum and version first.";
    packSelect.focus();
    return;
  }
  try {
    const published = await fetch(`/curricula/packs/${encodeURIComponent(pack)}-v${version}-asks.json`);
    if (!published.ok) throw new Error("The selected curriculum version is unavailable.");
    const data = await published.json();
    const form = Object.fromEntries(new FormData(event.target));
    const entry = await reviewApi("entries", { token, body: { ...form, pack, version, sha256: data.content_sha256,
      level: form.level === "" ? null : Number(form.level) } });
    sessionStatus.textContent = `Review recorded. Reference ${entry.review.id}.`;
    loadHistory();
  } catch (error) { sessionStatus.textContent = error.message; }
});

function field(form, title, type, name) {
  const label = document.createElement("label");
  label.textContent = title;
  const input = document.createElement("input");
  input.type = type;
  input.name = name;
  label.append(input);
  form.append(label);
  return input;
}

function renderRequest(row) {
  const section = document.createElement("article");
  section.className = "review-request";
  const header = document.createElement("h4");
  header.textContent = row.subject || "Reviewer application";
  const info = document.createElement("p");
  info.textContent = `${row.from} · ${row.status} · ${new Date(row.receivedAt).toLocaleString()}`;
  const message = document.createElement("pre");
  message.textContent = row.message;
  const form = document.createElement("form");
  form.className = "review-fields";
  const display = field(form, "Public display name for approval", "text", "displayName");
  display.maxLength = 60;
  const verified = field(form, "I verified this applicant’s identity", "checkbox", "verified");
  verified.parentElement.classList.add("review-check");
  for (const [decision, label] of [["replied", "Mark replied"], ["approved", "Approve access"], ["declined", "Decline"], ["revoked", "Revoke access"]]) {
    if (row.status === "approved" && decision !== "revoked") continue;
    if (row.status !== "approved" && decision === "revoked") continue;
    const button = document.createElement("button");
    button.type = "submit";
    button.value = decision;
    button.textContent = label;
    form.append(button);
  }
  const actionStatus = document.createElement("p");
  actionStatus.setAttribute("role", "status");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    if (!button || button.disabled) return;
    button.disabled = true;
    const ownerSession = token;
    try {
      const saved = await reviewApi("requests/decision", { token: ownerSession, body: { id: row.id, decision: button.value,
        displayName: display.value, identityVerified: verified.checked } });
      if (token !== ownerSession) return;
      if (saved.credential) {
        byId("review-issued").hidden = false;
        byId("review-issued-key").value = saved.credential;
        byId("review-issued-key").focus();
      }
      await loadQueue();
      byId("review-queue-status").textContent = `Application ${saved.status}.`;
      if (!saved.credential) byId("review-reload").focus();
    } catch (error) { actionStatus.textContent = error.message; }
    finally { button.disabled = false; }
  });
  section.append(header, info, message, form, actionStatus);
  return section;
}

async function loadQueue() {
  const status = byId("review-queue-status");
  status.textContent = "Loading applications…";
  const ownerSession = token;
  try {
    const data = await reviewApi("requests", { token: ownerSession });
    if (!ownerSession || token !== ownerSession) return;
    byId("review-queue").replaceChildren(...data.requests.map(renderRequest));
    status.textContent = data.requests.length ? "" : "No reviewer applications.";
  } catch (error) { status.textContent = error.message; }
}
byId("review-reload").addEventListener("click", loadQueue);
initialize();
