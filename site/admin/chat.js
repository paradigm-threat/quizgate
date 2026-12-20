import {
  CHAT_ACCOUNT_KEY,
  CHAT_NS_KEY,
  accountTag,
  advancedUnavailableLine,
  batchResultLine,
  capHistory,
  chatStorageKey,
  classifyIntent,
  countDoneEmpty,
  drainConfirmNeeded,
  escapeHtml,
  helperAvailabilityName,
  needsYouLabel,
  pendingAnswer,
  pendingEventLine,
  redactText,
} from "/admin/chatLogic.js";
import {
  DEFAULT_PACK_GRAPH,
  analyzeBasicCuration,
  buildNanoPrompt,
  formatBasicReport,
  graphFromIndex,
  nanoFactsFromReport,
} from "/admin/basicCuration.js";

const PROMPTS = [
  "Run basic curation",
  "Advanced curation",
  "How did today go?",
  "What is pending?",
  "What changed recently?",
];

let api = null;
let state = emptyState();
let idleTimer = null;
let modelSession = null;
let downloadAbort = null;
let composerDraft = "";

function emptyState() {
  return {
    mounted: false,
    sheet: false,
    lines: [],
    truncated: false,
    helper: "unavailable",
    busy: false,
    confirm: false,
    cap: 32,
    ns: "",
    afterConfirm: "basic",
    lastReport: null,
    graph: DEFAULT_PACK_GRAPH,
  };
}

function $(id) {
  return document.getElementById(id);
}

function languageModelApi() {
  return globalThis.LanguageModel || globalThis.ai?.languageModel || null;
}

function snapshot() {
  return (
    api?.getSnapshot?.() || {
      pendingStatus: "unknown",
      pendingTotal: null,
      proposalPresent: false,
      lastSync: "",
      stats: null,
      lastCuration: null,
      profileHistoryAt: "",
    }
  );
}

function labelNow() {
  const s = snapshot();
  return needsYouLabel({
    pendingStatus: s.pendingStatus,
    pendingTotal: s.pendingTotal,
    proposalPresent: s.proposalPresent,
  });
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function persist() {
  if (!state.ns) return;
  try {
    const capped = capHistory(state.lines);
    state.lines = capped.lines;
    state.truncated = state.truncated || capped.truncated;
    localStorage.setItem(
      chatStorageKey(state.ns),
      JSON.stringify({ version: 1, truncated: state.truncated, lines: state.lines }),
    );
  } catch {
    /* storage errors start a fresh in-memory chat */
  }
}

function loadHistory() {
  if (!state.ns) return;
  try {
    const saved = JSON.parse(localStorage.getItem(chatStorageKey(state.ns)) || "null");
    if (saved?.version === 1 && Array.isArray(saved.lines)) {
      const capped = capHistory(saved.lines.filter((line) => line && typeof line.text === "string"));
      state.lines = capped.lines.map((line) => ({
        kind: line.kind === "parent" || line.kind === "answer" ? line.kind : "event",
        text: redactText(line.text),
        time: line.time || "",
      }));
      state.truncated = Boolean(saved.truncated) || capped.truncated;
    }
  } catch {
    state.lines = [];
  }
}

async function bindAccount(uuid) {
  const tag = await accountTag(uuid);
  const prev = localStorage.getItem(CHAT_ACCOUNT_KEY);
  let ns = localStorage.getItem(CHAT_NS_KEY);
  if (!ns || (prev && prev !== tag)) {
    if (ns) {
      try {
        localStorage.removeItem(chatStorageKey(ns));
      } catch {
        /* */
      }
    }
    ns = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
    localStorage.setItem(CHAT_NS_KEY, ns);
  }
  localStorage.setItem(CHAT_ACCOUNT_KEY, tag);
  state.ns = ns;
}

export function clearChatHistory() {
  releaseHelper();
  const ns = localStorage.getItem(CHAT_NS_KEY);
  try {
    if (ns) localStorage.removeItem(chatStorageKey(ns));
    localStorage.removeItem(CHAT_NS_KEY);
    localStorage.removeItem(CHAT_ACCOUNT_KEY);
  } catch {
    /* */
  }
  state = emptyState();
  composerDraft = "";
  const root = $("qgChat");
  if (root) root.innerHTML = "";
}

function event(text) {
  state.lines.push({ kind: "event", text: redactText(text), time: nowTime() });
  persist();
}

function parentLine(text) {
  state.lines.push({ kind: "parent", text: redactText(text), time: nowTime() });
  persist();
}

function answer(text) {
  state.lines.push({ kind: "answer", text: redactText(text), time: nowTime() });
  persist();
}

function releaseHelper() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (downloadAbort) {
    try {
      downloadAbort.abort();
    } catch {
      /* */
    }
    downloadAbort = null;
  }
  if (modelSession) {
    try {
      modelSession.destroy?.();
    } catch {
      /* */
    }
    modelSession = null;
    if (state.mounted) event("On-device helper released");
  }
}

function bumpIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (modelSession) releaseHelper();
    render();
  }, 300000);
}

async function detectHelper() {
  const LM = languageModelApi();
  if (!LM || typeof LM.availability !== "function") {
    state.helper = "unavailable";
    return state.helper;
  }
  try {
    const value = await LM.availability({
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    });
    state.helper = helperAvailabilityName(value);
  } catch {
    state.helper = "unavailable";
  }
  return state.helper;
}

async function ensureModel() {
  const LM = languageModelApi();
  if (state.helper !== "available" || !LM?.create) return null;
  if (modelSession) return modelSession;
  modelSession = await LM.create({
    expectedInputs: [{ type: "text", languages: ["en"] }],
    expectedOutputs: [{ type: "text", languages: ["en"] }],
  });
  bumpIdle();
  return modelSession;
}

async function loadGraph() {
  try {
    const res = await fetch("/curricula/index.json", { cache: "no-store" });
    if (!res.ok) return;
    state.graph = graphFromIndex(await res.json());
  } catch {
    state.graph = DEFAULT_PACK_GRAPH;
  }
}

function currentReport(pendingDrained) {
  const s = snapshot();
  const report = analyzeBasicCuration({
    stats: s.stats,
    graph: state.graph,
    pendingDrained,
  });
  state.lastReport = report;
  if (api?.setBasicReport) api.setBasicReport(report);
  return report;
}

function knownFacts() {
  const s = snapshot();
  const live = s.stats?.live_readiness;
  const report = state.lastReport || currentReport(null);
  return {
    pending: s.pendingStatus === "ok" ? s.pendingTotal : "unknown",
    proposal: Boolean(s.proposalPresent || report.proposalPresent),
    lastSync: s.lastSync || "unknown",
    todayAsked: s.todayAsked ?? "unknown",
    accuracy: s.accuracy ?? "unknown",
    level: s.level ?? "unknown",
    liveEligible: live?.level_up?.eligible ?? "unknown",
    lastCuration: s.lastCuration
      ? batchResultLine({
          processed: s.lastCuration.drained,
          closedWithoutTip: countDoneEmpty(s.lastCuration.results),
          proposalsReturned: s.proposalPresent ? 1 : 0,
          pendingAfter: s.pendingStatus === "ok" ? s.pendingTotal : "unknown",
        })
      : "none",
    profileHistoryAt: s.profileHistoryAt || "unknown",
    basic: nanoFactsFromReport(report),
  };
}

async function modelReply(question) {
  const session = await ensureModel();
  if (!session) return null;
  const facts = knownFacts();
  const prompt = buildNanoPrompt(redactText(question), facts);
  const text = await session.prompt(prompt);
  bumpIdle();
  return redactText(String(text || "").trim());
}

function renderLog() {
  if (!state.lines.length) return '<p class="qg-empty">No chat history yet.</p>';
  return (
    '<div class="qg-log" role="log" aria-live="polite">' +
    (state.truncated
      ? '<p class="small">Older chat lines were removed to keep the history manageable. You can clear chat.</p>'
      : "") +
    state.lines
      .map((line) => {
        const cls =
          line.kind === "parent" ? "qg-parent" : line.kind === "answer" ? "qg-answer" : "qg-event";
        return (
          '<div class="' +
          cls +
          '"><span class="qg-time">' +
          escapeHtml(line.time) +
          "</span><span>" +
          escapeHtml(line.text) +
          "</span></div>"
        );
      })
      .join("") +
    "</div>"
  );
}

function helperNotice() {
  if (state.helper === "unavailable") {
    return '<p class="qg-helper-notice">You can still review by hand. Written replies from the on-device helper aren’t available in this browser.</p>';
  }
  if (state.helper === "downloadable") {
    return '<p class="qg-helper-notice">Optional written helper replies need a one-time download on a supported desktop.</p>';
  }
  if (state.helper === "downloading") {
    return '<p class="qg-helper-notice">The helper is downloading. Page-written answers still work.</p>';
  }
  return "";
}

function confirmMarkup() {
  if (!state.confirm) return "";
  const s = snapshot();
  const n = s.pendingStatus === "ok" ? s.pendingTotal : 0;
  return (
    '<div class="qg-confirm"><h3>Process this batch?</h3><p>' +
    escapeHtml(String(n)) +
    " jobs pending. Routine jobs close without a tip. No standing settings change.</p>" +
    '<label for="qgChatCap">Batch cap (1–32)</label>' +
    '<input id="qgChatCap" type="number" min="1" max="32" value="' +
    escapeHtml(String(state.cap)) +
    '">' +
    '<div class="qg-confirm-actions"><button type="button" class="btn" data-chat="confirm-batch">Confirm</button> ' +
    '<button type="button" class="btn btn-secondary" data-chat="cancel-batch">Cancel</button></div></div>'
  );
}

function render() {
  const root = $("qgChat");
  if (!root || !state.mounted) return;
  const draftEl = $("qgMessage");
  if (draftEl) composerDraft = draftEl.value;
  const label = labelNow();
  const unknown = snapshot().pendingStatus !== "ok";
  root.classList.toggle("qg-sheet-open", state.sheet);
  document.body.classList.toggle("qg-sheet-visible", state.sheet);
  root.setAttribute("aria-label", "Chat panel");
  root.innerHTML =
    '<button class="qg-dock btn" type="button" data-chat="open" aria-expanded="' +
    String(state.sheet) +
    '"><span>Chat</span><span class="qg-dock-status">' +
    escapeHtml(label) +
    '</span><span class="qg-dock-open">Open</span></button>' +
    '<div class="qg-chat-inner">' +
    '<header class="qg-chat-head"><div><div class="qg-sheet-brand"><img src="/admin/assets/brand/mark.svg" alt=""><strong>QuizGate</strong></div><h2>Chat</h2><p>Review events and questions</p></div>' +
    '<button type="button" class="btn btn-secondary qg-close" data-chat="close">Close</button></header>' +
    '<div class="qg-chat-scroll" tabindex="0" aria-label="Chat">' +
    '<div class="qg-review-row"><strong>' +
    escapeHtml(label) +
    '</strong><button type="button" class="btn" data-chat="review"' +
    (state.busy ? " disabled" : "") +
    ">Do today’s review</button>" +
    (unknown ? '<button type="button" class="btn btn-secondary" data-chat="refresh">Refresh</button>' : "") +
    "</div>" +
    confirmMarkup() +
    helperNotice() +
    renderLog() +
    "</div>" +
    '<div class="qg-chat-bottom">' +
    '<div class="qg-prompts">' +
    PROMPTS.map(
      (p) =>
        '<button type="button" class="btn btn-secondary" data-chat="prompt" data-prompt="' +
        escapeHtml(p) +
        '">' +
        escapeHtml(p) +
        "</button>",
    ).join("") +
    "</div>" +
    '<label class="sr-only" for="qgMessage">Message</label>' +
    '<div class="qg-composer"><textarea id="qgMessage" rows="2" placeholder="Ask about learning or review…"></textarea>' +
    '<button type="button" class="btn" data-chat="send"' +
    (state.busy ? " disabled" : "") +
    ">Send</button></div>" +
    '<p class="small qg-composer-help">English text only. Enter sends; Shift+Enter adds a line. Do not enter private details.</p>' +
    '<div class="qg-chat-actions">' +
    '<button type="button" class="btn btn-ghost" data-chat="jump">Jump to latest</button>' +
    '<button type="button" class="btn btn-ghost" data-chat="clear">Clear chat</button>' +
    '<button type="button" class="btn btn-ghost" data-chat="copy">Copy log</button>' +
    (modelSession ? '<button type="button" class="btn btn-ghost" data-chat="end">End chat</button>' : "") +
    (state.busy && modelSession
      ? '<button type="button" class="btn btn-ghost" data-chat="stop">Stop</button>'
      : "") +
    "</div></div></div>";
  const box = $("qgMessage");
  if (box) {
    box.value = composerDraft;
    box.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendCurrent();
      }
    };
  }
}

async function refreshFromChat() {
  try {
    await api.refreshAll();
  } catch (e) {
    if (e?.status === 401) return;
    event("We couldn’t read this account. Check your connection and refresh.");
    render();
  }
}

export async function startChatReview() {
  await startReview({ nested: false });
}

async function finishCurationReport({ advanced = false, pendingDrained = null } = {}) {
  try {
    await api.refreshAll();
  } catch {
    /* snapshot may still be usable */
  }
  await loadGraph();
  const report = currentReport(pendingDrained);
  const scripted = formatBasicReport(report);
  if (!advanced) {
    answer(scripted);
    return report;
  }
  if (state.helper !== "available") {
    answer(advancedUnavailableLine() + " " + scripted);
    return report;
  }
  try {
    const reply = await modelReply(
      "Write a short parent brief from the basic curation report. Include rates, bump, mix add or remove, and what still needs a decision.",
    );
    answer(reply || scripted);
  } catch {
    event("Onboard help couldn’t finish that reply. Showing the basic analysis.");
    answer(scripted);
  }
  return report;
}

async function startReview({ nested = false, advanced = false } = {}) {
  if (state.busy && !nested) return;
  if (!nested) state.busy = true;
  state.afterConfirm = advanced ? "advanced" : "basic";
  render();
  try {
    await api.refreshPending();
    const s = snapshot();
    event(pendingEventLine(s.pendingStatus, s.pendingTotal));
    if (s.pendingStatus !== "ok") {
      answer("Pending is unknown. Refresh to check again.");
      state.confirm = false;
    } else if (drainConfirmNeeded(s.pendingStatus, s.pendingTotal)) {
      event("Batch waiting for your confirmation");
      state.confirm = true;
      if (matchMedia("(max-width: 1100px)").matches) state.sheet = true;
    } else {
      event("No pending jobs to drain. Running the curation report.");
      state.confirm = false;
      await finishCurationReport({ advanced, pendingDrained: 0 });
    }
  } catch (e) {
    if (e?.status !== 401) event("Pending is unknown. Refresh to check again.");
  } finally {
    if (!nested) state.busy = false;
    persist();
    render();
  }
}

async function confirmBatch() {
  const capEl = $("qgChatCap");
  let cap = Number(capEl?.value || state.cap);
  if (!Number.isFinite(cap)) cap = 32;
  cap = Math.min(32, Math.max(1, Math.round(cap)));
  state.cap = cap;
  state.confirm = false;
  state.busy = true;
  event("Processing a confirmed batch…");
  render();
  try {
    const result = await api.runCurate(cap);
    await api.refreshPending();
    const s = snapshot();
    const processed = result?.drained ?? 0;
    event(
      batchResultLine({
        processed,
        closedWithoutTip: countDoneEmpty(result?.results) || processed,
        proposalsReturned: s.proposalPresent ? 1 : 0,
        pendingAfter: s.pendingStatus === "ok" ? s.pendingTotal : "unknown",
      }),
    );
    if (s.proposalPresent) event("A proposal is ready — Review in Decisions");
    if (s.pendingStatus !== "ok") {
      event("We couldn’t confirm the result. Refresh pending jobs before processing another batch.");
    }
    await finishCurationReport({
      advanced: state.afterConfirm === "advanced",
      pendingDrained: processed,
    });
  } catch {
    try {
      await api.refreshPending();
    } catch {
      /* keep unknown */
    }
    event("We couldn’t confirm the result. Refresh pending jobs before processing another batch.");
  } finally {
    state.busy = false;
    persist();
    render();
  }
}

async function answerQuestion(text) {
  const intent = classifyIntent(text);
  if (intent === "pending") {
    await api.refreshPending();
    const next = snapshot();
    event(pendingEventLine(next.pendingStatus, next.pendingTotal));
    answer(
      pendingAnswer({
        pendingStatus: next.pendingStatus,
        pendingTotal: next.pendingTotal,
        proposalPresent: next.proposalPresent,
      }),
    );
    return;
  }
  if (intent === "review" || intent === "curate") {
    await startReview({ nested: true, advanced: false });
    return;
  }
  if (intent === "advanced") {
    if (state.helper !== "available") {
      answer(advancedUnavailableLine() + " Use Run basic curation.");
      return;
    }
    await startReview({ nested: true, advanced: true });
    return;
  }
  if (intent === "progress") {
    await api.refreshAll();
    const next = snapshot();
    if (next.stats) {
      answer(
        "Today asked: " +
          (next.todayAsked ?? "unknown") +
          ". 7-day accuracy: " +
          (next.accuracy ?? "unknown") +
          ", excluding skips. Curriculum level last reported: " +
          (next.level ?? "unknown") +
          ". Open Progress for the day reports.",
      );
    } else {
      answer("No progress count is confirmed here. Refresh Progress to check the latest reports.");
    }
    return;
  }
  if (intent === "recent") {
    const s = snapshot();
    const bits = [];
    if (s.lastSync) bits.push("Last recorded sync: " + s.lastSync);
    if (s.profileHistoryAt) bits.push("Latest profile history: " + s.profileHistoryAt);
    if (s.lastCuration) {
      bits.push(
        batchResultLine({
          processed: s.lastCuration.drained,
          closedWithoutTip: countDoneEmpty(s.lastCuration.results),
          proposalsReturned: s.proposalPresent ? 1 : 0,
          pendingAfter: s.pendingStatus === "ok" ? s.pendingTotal : "unknown",
        }),
      );
    }
    answer(
      bits.length
        ? bits.join(" ")
        : "No recent change is confirmed here. Check Profile or refresh Status.",
    );
    return;
  }
  if (state.helper === "available") {
    try {
      await api.refreshAll();
      await loadGraph();
      currentReport(null);
      const reply = await modelReply(text);
      if (reply) {
        answer(reply);
        return;
      }
    } catch {
      event("Onboard help couldn’t finish that reply. Try again, or use basic curation.");
    }
  }
  answer(
    "I can help with shared learning counts, pending jobs and recent changes. Try Run basic curation, Advanced curation, or one of the suggested questions.",
  );
}

async function sendCurrent(forced) {
  const box = $("qgMessage");
  const text = String(forced || box?.value || "").trim();
  if (!text || state.busy) return;
  composerDraft = "";
  if (box) box.value = "";
  parentLine(text);
  state.busy = true;
  render();
  try {
    await answerQuestion(text);
  } finally {
    state.busy = false;
    persist();
    render();
    $("qgMessage")?.focus();
  }
}

async function enableHelper() {
  const LM = languageModelApi();
  if (state.helper !== "downloadable" || !LM?.create) return;
  state.helper = "downloading";
  renderAgentHelper();
  downloadAbort = new AbortController();
  try {
    const session = await LM.create({
      signal: downloadAbort.signal,
      monitor(m) {
        m.addEventListener("downloadprogress", () => {
          state.helper = "downloading";
          renderAgentHelper();
        });
      },
    });
    session.destroy?.();
    await detectHelper();
  } catch {
    await detectHelper();
  } finally {
    downloadAbort = null;
    render();
    renderAgentHelper();
  }
}

export function renderAgentHelper() {
  const el = $("agentHelperBody");
  const actions = $("agentHelperActions");
  if (!el) return;
  if (actions) actions.innerHTML = "";
  if (state.helper === "unavailable") {
    el.textContent =
      "You can still review by hand. Written replies from the on-device helper aren’t available in this browser.";
    return;
  }
  if (state.helper === "downloadable") {
    el.textContent =
      "Download a few gigabytes once on an unmetered connection. After that, the helper can run on this computer when needed.";
    if (actions) {
      const enable = document.createElement("button");
      enable.className = "btn";
      enable.type = "button";
      enable.textContent = "Enable onboard help";
      enable.onclick = () => enableHelper();
      const later = document.createElement("button");
      later.className = "btn btn-secondary";
      later.type = "button";
      later.textContent = "Not now";
      actions.append(enable, later);
    }
    return;
  }
  if (state.helper === "downloading") {
    el.textContent = "On-device model download in progress.";
    return;
  }
  el.textContent =
    "Available when needed. Opening a page or checking pending jobs does not load the helper.";
}

export async function mountChat(hooks, uuid) {
  api = hooks;
  state.mounted = true;
  state.sheet = false;
  await bindAccount(uuid);
  loadHistory();
  await loadGraph();
  await detectHelper();
  if (!state.lines.length) {
    event("Signed in");
    const s = snapshot();
    if (s.lastSync) event("Last recorded sync: " + s.lastSync);
    event(pendingEventLine(s.pendingStatus, s.pendingTotal));
    if (state.helper === "unavailable") event("On-device helper unavailable");
    else if (state.helper === "downloadable") event("On-device helper download needed");
    else if (state.helper === "available") event("On-device helper ready");
  }
  render();
  renderAgentHelper();
  wireRoot();
}

export function unmountChat() {
  releaseHelper();
  state.mounted = false;
  state.sheet = false;
  document.body.classList.remove("qg-sheet-visible");
  const root = $("qgChat");
  if (root) {
    root.classList.remove("qg-sheet-open");
    root.innerHTML = "";
  }
}

export function onAdminSnapshot() {
  if (!state.mounted) return;
  render();
  renderAgentHelper();
}

export function noteChatEvent(text) {
  if (!state.mounted || !text) return;
  event(text);
  render();
}

function wireRoot() {
  const root = $("qgChat");
  if (!root || root.dataset.wired === "1") return;
  root.dataset.wired = "1";
  root.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-chat]");
    if (!btn) return;
    const action = btn.dataset.chat;
    if (action === "open") {
      state.sheet = true;
      render();
      $("qgMessage")?.focus();
    } else if (action === "close") {
      state.sheet = false;
      render();
      root.querySelector(".qg-dock")?.focus();
    } else if (action === "review") {
      await startChatReview();
    } else if (action === "refresh") {
      await refreshFromChat();
    } else if (action === "confirm-batch") {
      await confirmBatch();
    } else if (action === "cancel-batch") {
      state.confirm = false;
      render();
    } else if (action === "prompt") {
      await sendCurrent(btn.dataset.prompt);
    } else if (action === "send") {
      await sendCurrent();
    } else if (action === "clear") {
      releaseHelper();
      state.lines = [];
      state.truncated = false;
      persist();
      event("Chat history has been cleared from this browser.");
      render();
    } else if (action === "copy") {
      const text = state.lines
        .filter((line) => line.kind === "event")
        .map((line) => line.time + " " + line.text)
        .join("\n");
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        /* */
      }
    } else if (action === "jump") {
      root.querySelector(".qg-chat-scroll")?.scrollTo({ top: 99999 });
    } else if (action === "end" || action === "stop") {
      releaseHelper();
      render();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.sheet) {
      state.sheet = false;
      render();
      root.querySelector(".qg-dock")?.focus();
    }
  });
  matchMedia("(max-width: 1100px)").addEventListener("change", (e) => {
    if (!e.matches && state.sheet) {
      state.sheet = false;
      render();
    }
  });
}
