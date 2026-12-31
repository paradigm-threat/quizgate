import { createRecoveryPanel } from "/admin/recovery.js";
import { createFamilyPanel } from "/admin/family.js";
import {
  DEVICE_PLAYBOOKS,
  KNOWN_UUID_MODELS,
  resolvePlaybook,
  latestDeviceModel,
} from "/admin/devices.js";
import {
  saveTrustedSession,
  loadTrustedSession,
  clearTrustedSession,
  clearAllTrusted,
  saveIdentity,
  loadIdentity,
  platformPasskeyAvailable,
  loadPasskeyMeta,
  registerPasskey,
  unlockWithPasskey,
  removePasskey,
  passkeysSupported,
} from "/admin/trustedStore.js";
import { needsYouLabel } from "/admin/chatLogic.js";
import {
  DEFAULT_PACK_GRAPH,
  analyzeBasicCuration,
  formatBasicReport,
  graphFromIndex,
} from "/admin/basicCuration.js";
import {
  mountChat,
  unmountChat,
  clearChatHistory,
  onAdminSnapshot,
  startChatReview,
} from "/admin/chat.js";

const API = "https://api.quizgate.app";
const TOKEN_KEY = "quizgate_admin_token";
const UUID_KEY = "quizgate_admin_uuid";
const PERSIST_KEY = "quizgate_admin_persist";
const EMAIL_KEY = "quizgate_admin_email";
const NICK_KEY = "quizgate_device_nicknames";
const FAMILY_KEY = "quizgate_device_families";
const QUEUE_KEY = "quizgate_admin_pending_overrides";
const STALE_MS = 36 * 60 * 60 * 1000;
const RESEND_COOLDOWN_S = 45;
const PAGE_IDS = [
  "status",
  "progress",
  "decisions",
  "curate",
  "settings",
  "profile",
  "device",
  "agent",
  "privacy",
  "account",
];
const NAV_PRIMARY = [
  { id: "status", label: "Status" },
  { id: "progress", label: "Progress" },
  { id: "decisions", label: "Decisions" },
  { id: "curate", label: "Manual curation" },
];
const NAV_MORE = [
  { id: "settings", label: "Settings" },
  { id: "profile", label: "Profile" },
  { id: "device", label: "Tablet care" },
  { id: "agent", label: "Agent" },
  { id: "privacy", label: "Privacy" },
  { id: "account", label: "Account" },
];

let activityChart = null;
let lastStats = null;
let chartRows = [];
let pendingOverrides = null;
let resendUntil = 0;
let currentPage = "status";
let pendingCheck = { status: "unknown", jobs: [], total: null, error: "" };
let mcpStats = null;
let lastCuration = null;
let lastBasicReport = null;
let packGraph = DEFAULT_PACK_GRAPH;
let lastHealth = null;
let decisionView = { dismissed: false, deferred: false, keepLevel: false };
let curateBusy = false;
let curateArmed = false;
let chatMounted = false;
let lastProfileHistoryAt = "";
let lastSyncText = "";

function $(id) {
  return document.getElementById(id);
}

function onAdminHost() {
  return location.hostname === "admin.quizgate.app";
}

function adminBase() {
  if (onAdminHost() && !location.pathname.startsWith("/admin")) return "";
  return "/admin";
}

function pageHref(page) {
  const base = adminBase();
  if (page === "login") return base ? base + "/" : "/";
  return (base || "") + "/" + page;
}

function parsePage() {
  let p = location.pathname.replace(/\/+$/, "") || "/";
  if (p === "/admin" || p === "/index" || p === "/") return "status";
  if (p.startsWith("/admin/")) p = p.slice(6);
  const name = p.replace(/^\//, "");
  return PAGE_IDS.includes(name) ? name : "status";
}

function renderNav(targetId, items) {
  const nav = $(targetId);
  if (!nav) return;
  nav.innerHTML = "";
  for (const item of items) {
    const a = document.createElement("a");
    a.href = pageHref(item.id);
    a.dataset.nav = item.id;
    a.textContent = item.label;
    if (item.id === currentPage) a.setAttribute("aria-current", "page");
    nav.appendChild(a);
  }
}

let refreshFamily;
let refreshRecovery;

function showPage(page, { push = false } = {}) {
  currentPage = PAGE_IDS.includes(page) ? page : "status";
  for (const id of PAGE_IDS) {
    const el = $("page-" + id);
    if (el) el.classList.toggle("hidden", id !== currentPage);
  }
  renderNav("navPrimary", NAV_PRIMARY);
  renderNav("navMore", NAV_MORE);
  renderNav("navPrimaryMobile", NAV_PRIMARY);
  renderNav("navMoreMobile", NAV_MORE);
  const titles = {
    status: "Learning today",
    progress: "Progress",
    decisions: "Needs your decision",
    curate: "Manual curation",
    settings: "Learning and lock settings",
    profile: "Profile",
    device: "Tablet care",
    agent: "Agent",
    privacy: "What is shared",
    account: "Session and account",
  };
  if ($("deviceTitle") && !nickMap()[localStorage.getItem(UUID_KEY) || ""]) {
    $("deviceTitle").textContent = titles[currentPage] || "Learning today";
  }
  const href = pageHref(currentPage);
  if (push && location.pathname.replace(/\/+$/, "") !== href.replace(/\/+$/, "")) {
    history.pushState({ page: currentPage }, "", href);
  }
  const main = $("main");
  if (main) main.focus({ preventScroll: true });
  if (currentPage === "account" && localStorage.getItem(TOKEN_KEY)) {
    refreshFamily ||= createFamilyPanel($("familyPanel"), api);
    void refreshFamily();
    refreshRecovery ||= createRecoveryPanel($("familyRecoveryPanel"), api);
    void refreshRecovery();
  }
}

function structuredMcp(data) {
  const result = data?.result || {};
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  const text = result.content?.[0]?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return { text };
    }
  }
  return result;
}

async function mcpCall(name, args = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(API + "/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: "Bearer " + token,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || data?.error?.message === "unauthorized") {
    const err = new Error("unauthorized");
    err.status = 401;
    err.code = "unauthorized";
    throw err;
  }
  if (!res.ok) {
    const err = new Error(data?.error?.message || "http_" + res.status);
    err.status = res.status;
    throw err;
  }
  if (data.error) {
    throw new Error(data.error.message || "mcp_error");
  }
  const payload = structuredMcp(data);
  if (data.result?.isError || payload?.error) {
    throw new Error(payload.error || "mcp_tool_error");
  }
  return payload;
}

function liveProposal() {
  if (decisionView.dismissed || decisionView.keepLevel) return null;
  const live = mcpStats?.live_readiness || {};
  const report = lastBasicReport;
  if (report) {
    if (!report.proposalPresent) return null;
    return {
      ...live,
      next_level: report.nextLevel ?? null,
      next_curriculum_id: report.mixAdd ?? null,
      mix_add: report.mixAdd ?? null,
      mix_remove: report.mixRemove ?? [],
      reasons: [report.bump, report.curriculum].filter(Boolean),
    };
  }
  const nextLevel = live.next_level ?? null;
  const mixAdd = live.mix_add ?? live.next_curriculum_id ?? null;
  const mixRemove = live.mix_remove ?? [];
  const eligible = live.level_up?.eligible === true;
  if (nextLevel == null && !mixAdd && !(mixRemove && mixRemove.length) && !eligible) {
    return null;
  }
  return {
    ...live,
    next_level: nextLevel,
    next_curriculum_id: mixAdd,
    mix_add: mixAdd,
    mix_remove: mixRemove,
    reasons: live.reasons,
  };
}

function sharedNeedsYou() {
  return needsYouLabel({
    pendingStatus: pendingCheck.status,
    pendingTotal: pendingCheck.total,
    proposalPresent: Boolean(liveProposal()),
  });
}

function renderNeedsYou() {
  const pill = $("needsYouPill");
  const body = $("needsYouBody");
  const actions = $("needsYouActions");
  if (!pill || !body) return;
  if (actions) actions.innerHTML = "";
  const proposal = liveProposal();
  const label = sharedNeedsYou();
  const unknown = pendingCheck.status !== "ok";
  setPill(pill, label, unknown ? "unknown" : label === "Nothing waiting" ? "on" : "stale");
  if (unknown) {
    body.textContent = "We couldn't check for decisions. Refresh to try again.";
  } else if (proposal) {
    const bits = [];
    if (proposal.next_level != null) bits.push("suggested level " + proposal.next_level);
    if (proposal.mix_add || proposal.next_curriculum_id) {
      bits.push("suggested mix add " + (proposal.mix_add || proposal.next_curriculum_id));
    }
    if (proposal.mix_remove?.length) bits.push("suggested mix remove " + proposal.mix_remove.join(", "));
    const total = pendingCheck.total ?? 0;
    body.textContent =
      "A level or settings proposal is ready for your review" +
      (bits.length ? " (" + bits.join(", ") + ")" : "") +
      "." +
      (total ? " There are also " + total + " curation jobs to review." : "");
  } else if ((pendingCheck.total ?? 0) > 0) {
    body.textContent = "There are " + pendingCheck.total + " curation jobs to review.";
  } else {
    body.textContent = "No pending jobs or proposals were found in the latest successful check.";
  }
  if (actions) {
    const review = document.createElement("button");
    review.className = "btn";
    review.type = "button";
    review.textContent = "Do today’s review";
    review.onclick = () => startChatReview();
    actions.appendChild(review);
    if (unknown) {
      const btn = document.createElement("button");
      btn.className = "btn btn-secondary";
      btn.type = "button";
      btn.textContent = "Refresh";
      btn.onclick = () => refreshStats();
      actions.appendChild(btn);
    }
    const a = document.createElement("a");
    a.className = "btn btn-secondary";
    a.href = pageHref("decisions");
    a.dataset.nav = "decisions";
    a.textContent = "Review decisions";
    actions.appendChild(a);
  }
}

function renderDecisions() {
  const proposalBody = $("decisionProposalBody");
  const jobsTitle = $("decisionJobsTitle");
  const jobsBody = $("decisionJobsBody");
  const proposal = liveProposal();
  if (proposalBody) {
    if (decisionView.dismissed) {
      proposalBody.textContent =
        "Proposal dismissed in this session. It may reappear after reload.";
    } else if (decisionView.keepLevel) {
      proposalBody.textContent =
        "Current level kept. No settings were written.";
    } else if (decisionView.deferred && proposal) {
      proposalBody.textContent =
        "Decide later is saved in this session. The proposal is still waiting.";
    } else if (proposal) {
      const bits = [];
      if (proposal.next_level != null) bits.push("next level " + proposal.next_level);
      if (proposal.mix_add || proposal.next_curriculum_id) {
        bits.push("mix add " + (proposal.mix_add || proposal.next_curriculum_id));
      }
      if (proposal.mix_remove?.length) {
        bits.push("mix remove " + proposal.mix_remove.join(", "));
      }
      if (Array.isArray(proposal.reasons) && proposal.reasons.length) {
        bits.push(proposal.reasons.join(", "));
      }
      proposalBody.textContent =
        "Live readiness returned: " + (bits.join(" · ") || "a proposal") +
        ". Nothing changes until you queue a settings override.";
    } else if (mcpStats) {
      proposalBody.textContent =
        "No live proposal in this session. Prefer live readiness over a stale tip score of 0.";
    } else {
      proposalBody.textContent =
        "No proposal in this session yet. Run Manual curation or Refresh.";
    }
  }
  if (pendingCheck.status !== "ok") {
    if (jobsTitle) jobsTitle.textContent = "Curation jobs unknown";
    if (jobsBody) jobsBody.textContent = "Couldn't check pending jobs. Refresh and try again.";
    return;
  }
  const total = pendingCheck.total ?? pendingCheck.jobs.length;
  if (jobsTitle) jobsTitle.textContent = total ? total + " pending jobs" : "No pending jobs";
  if (jobsBody) {
    jobsBody.textContent = total
      ? pendingCheck.jobs
          .map((j) => (j.type || "job") + (j.day ? " · " + j.day : ""))
          .join("; ")
      : "No pending curation jobs.";
  }
}

function renderCurateJobs() {
  const list = $("curateJobList");
  if (!list) return;
  if (pendingCheck.status !== "ok") {
    list.innerHTML = '<li class="hint">Couldn\'t check pending jobs.</li>';
    return;
  }
  if (!pendingCheck.jobs.length) {
    list.innerHTML = '<li class="hint">No pending curation jobs.</li>';
    return;
  }
  list.innerHTML = "";
  for (const job of pendingCheck.jobs) {
    const li = document.createElement("li");
    li.textContent =
      (job.type || "job") +
      (job.day ? " · " + job.day : "") +
      (job.asked != null ? " · asked " + job.asked : "");
    list.appendChild(li);
  }
}

function renderReadiness() {
  const el = $("curateReadyBody");
  if (!el) return;
  const live = mcpStats?.live_readiness;
  if (!live) {
    el.textContent = "Current readiness is unavailable.";
    return;
  }
  const tipScore = mcpStats?.profile?.readiness?.score;
  const bits = [];
  if (live.score != null) bits.push("live score " + Number(live.score).toFixed(2));
  if (live.level_up?.eligible) bits.push("level-up eligible");
  if (live.next_level != null) bits.push("next level " + live.next_level);
  if (live.mix_add || live.next_curriculum_id) {
    bits.push("mix add " + (live.mix_add || live.next_curriculum_id));
  }
  if (live.mix_remove?.length) bits.push("mix remove " + live.mix_remove.join(", "));
  if (live.keep_curriculum) bits.push("keep current curriculum");
  if (live.pack_mastery === "unknown") bits.push("pack-level mastery unknown");
  if (tipScore === 0) bits.push("tip score 0 is not live readiness");
  el.textContent = bits.join(" · ") || "Live readiness returned.";
}

async function refreshParentMcp() {
  pendingCheck = { status: "unknown", jobs: [], total: null, error: "" };
  try {
    const pending = await mcpCall("my_pending", { limit: 32 });
    const jobs = Array.isArray(pending.jobs) ? pending.jobs : [];
    pendingCheck = {
      status: "ok",
      jobs,
      total: pending.pending_total ?? pending.count ?? jobs.length,
      error: "",
    };
  } catch (e) {
    if (e.status === 401 || e.code === "unauthorized") throw e;
    pendingCheck.error = String(e.message || e);
  }
  try {
    mcpStats = await mcpCall("my_stats", { days: 14 });
  } catch (e) {
    if (e.status === 401 || e.code === "unauthorized") throw e;
    mcpStats = null;
  }
  await loadPackGraph();
  if (mcpStats) refreshBasicReport(lastCuration?.drained ?? null);
  renderNeedsYou();
  renderDecisions();
  renderCurateJobs();
  renderReadiness();
  onAdminSnapshot();
}

function chatHooks() {
  return {
    getSnapshot() {
      const days = lastStats?.days || [];
      const last = days.length ? days[days.length - 1] : null;
      const t = last?.today || {};
      const rows = buildChartRows(days, 7).filter((r) => !r.missing);
      const totals = { right: 0, wrong: 0 };
      for (const r of rows) {
        totals.right += Number(r.right) || 0;
        totals.wrong += Number(r.wrong) || 0;
      }
      const acc = accuracyPct(totals.right, totals.wrong);
      const profile = lastStats?.profile || {};
      return {
        pendingStatus: pendingCheck.status,
        pendingTotal: pendingCheck.total,
        proposalPresent: Boolean(liveProposal()),
        lastSync: lastSyncText,
        stats: mcpStats,
        lastCuration,
        lastBasicReport,
        profileHistoryAt: lastProfileHistoryAt,
        todayAsked: last ? Number(t.asked) || 0 : null,
        accuracy: acc == null ? null : acc + "%",
        level:
          profile?.settings?.curriculum_level != null
            ? "L" + profile.settings.curriculum_level
            : mcpStats?.profile?.settings?.curriculum_level != null
              ? "L" + mcpStats.profile.settings.curriculum_level
              : null,
      };
    },
    async refreshAll() {
      await refreshStats();
    },
    async refreshPending() {
      await refreshParentMcp();
    },
    async runCurate(limit) {
      lastCuration = await mcpCall("curate_mine", { limit });
      return lastCuration;
    },
    setBasicReport(report) {
      lastBasicReport = report || null;
      renderNeedsYou();
      renderDecisions();
      renderReadiness();
    },
  };
}

async function loadPackGraph() {
  try {
    const res = await fetch("/curricula/index.json", { cache: "no-store" });
    if (res.ok) {
      const index = await res.json();
      packGraph = graphFromIndex(index);
      fillCurriculumPickers(index);
    }
  } catch {
    packGraph = DEFAULT_PACK_GRAPH;
  }
}

function fillCurriculumPickers(index) {
  const packs = Array.isArray(index?.curricula) ? index.curricula.slice() : [];
  packs.sort((a, b) => (a.difficultyRank ?? 999) - (b.difficultyRank ?? 999)
    || String(a.id || "").localeCompare(String(b.id || "")));
  const sel = $("curriculum");
  if (sel) {
    const current = sel.value;
    sel.innerHTML = '<option value="">Inherit (blank)</option>';
    for (const p of packs) {
      const opt = document.createElement("option");
      opt.value = p.id;
      const ages = p.ageMin != null ? ` · ages ${p.ageMin}–${p.ageMax}` : "";
      opt.textContent = `${p.title || p.id} · ${p.id}${ages}`;
      sel.appendChild(opt);
    }
    if ([...sel.options].some((o) => o.value === current)) sel.value = current;
  }
  const list = $("mixPackList");
  if (list) {
    list.innerHTML = "";
    for (const p of packs) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.label = p.title || p.id;
      list.appendChild(opt);
    }
  }
}

function refreshBasicReport(pendingDrained) {
  lastBasicReport = analyzeBasicCuration({
    stats: mcpStats,
    graph: packGraph,
    pendingDrained,
  });
  return lastBasicReport;
}

async function ensureChatMounted(uuid) {
  if (chatMounted) {
    onAdminSnapshot();
    return;
  }
  await mountChat(chatHooks(), uuid);
  chatMounted = true;
}

function teardownChat({ wipeHistory = true } = {}) {
  if (wipeHistory) clearChatHistory();
  else unmountChat();
  chatMounted = false;
}

function msg(el, text, ok) {
  if (!el) return;
  el.textContent = text || "";
  el.className = "msg " + (ok ? "ok" : "err");
}

function nickMap() {
  try {
    return JSON.parse(localStorage.getItem(NICK_KEY) || "{}");
  } catch {
    return {};
  }
}

function familyMap() {
  try {
    return JSON.parse(localStorage.getItem(FAMILY_KEY) || "{}");
  } catch {
    return {};
  }
}

function queueMap() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveNickname(uuid, name) {
  const m = nickMap();
  if (name) m[uuid] = name;
  else delete m[uuid];
  localStorage.setItem(NICK_KEY, JSON.stringify(m));
}

function saveFamily(uuid, family) {
  const m = familyMap();
  if (family) m[uuid] = family;
  else delete m[uuid];
  localStorage.setItem(FAMILY_KEY, JSON.stringify(m));
}

function saveQueue(uuid, patch, jobId) {
  const m = queueMap();
  m[uuid] = { patch, jobId, queuedAt: Date.now() };
  localStorage.setItem(QUEUE_KEY, JSON.stringify(m));
}

function clearQueue(uuid) {
  const m = queueMap();
  delete m[uuid];
  localStorage.setItem(QUEUE_KEY, JSON.stringify(m));
}

function shortUuid(uuid) {
  if (!uuid || uuid.length < 12) return uuid || "";
  return uuid.slice(0, 4) + "…" + uuid.slice(-4);
}

async function api(path, opts = {}) {
  const headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.authorization = "Bearer " + token;
  const res = await fetch(API + path, Object.assign({}, opts, { headers }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "http_" + res.status);
    err.status = res.status;
    err.code = data.error || "";
    throw err;
  }
  return data;
}

function isPersistentSession() {
  return localStorage.getItem(PERSIST_KEY) === "1";
}

function setPersistentFlag(on) {
  if (on) localStorage.setItem(PERSIST_KEY, "1");
  else localStorage.removeItem(PERSIST_KEY);
}

function rememberedEmail() {
  return localStorage.getItem(EMAIL_KEY) || "";
}

async function applySessionLocal({ token, uuid, email, persistent }) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (uuid) localStorage.setItem(UUID_KEY, uuid);
  if (email) localStorage.setItem(EMAIL_KEY, email);
  setPersistentFlag(Boolean(persistent));
  if (persistent) {
    try {
      await saveTrustedSession({
        token,
        uuid,
        email: email || rememberedEmail(),
        persistent: true,
      });
    } catch (e) {
      console.warn("trusted vault save failed", e);
    }
  } else {
    // A stale vault would win on the next boot and swap the signed-in device.
    try {
      await clearTrustedSession();
    } catch {
      /* */
    }
  }
}

function syncKeepSignedInButton() {
  const btn = $("btnKeepSignedIn");
  if (!btn) return;
  const show = Boolean(localStorage.getItem(TOKEN_KEY)) && !isPersistentSession();
  btn.classList.toggle("hidden", !show);
  btn.disabled = false;
  btn.textContent = "Keep signed in";
}

async function syncPasskeyButton() {
  const btn = $("btnPasskey");
  const note = $("passkeyNote");
  if (!btn) return;
  const loggedIn = Boolean(localStorage.getItem(TOKEN_KEY));
  const supported = passkeysSupported() && (await platformPasskeyAvailable());
  if (!loggedIn || !supported) {
    btn.classList.add("hidden");
    if (note) note.classList.add("hidden");
    return;
  }
  btn.classList.remove("hidden");
  const meta = await loadPasskeyMeta();
  if (meta?.credentialId) {
    btn.textContent = "Remove passkey";
    btn.dataset.mode = "remove";
    if (note) {
      note.classList.remove("hidden");
      note.textContent = "Passkey unlock is on for this computer.";
    }
  } else {
    btn.textContent = "Add passkey";
    btn.dataset.mode = "add";
    if (note) {
      note.classList.toggle("hidden", !isPersistentSession());
      note.textContent = isPersistentSession()
        ? "Optional: add a device passkey (Face ID / Windows Hello) to unlock this vault."
        : "";
    }
  }
}

async function clearLocalSession({ wipeVault = true } = {}) {
  refreshFamily?.reset();
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(UUID_KEY);
  localStorage.removeItem(PERSIST_KEY);
  // Keep EMAIL_KEY + identity for autofill; wipe encrypted token vault.
  if (wipeVault) {
    try {
      await clearTrustedSession();
    } catch {
      /* */
    }
  }
}

async function forceReauth(reason) {
  const lastUuid = localStorage.getItem(UUID_KEY);
  teardownChat({ wipeHistory: true });
  await clearLocalSession({ wipeVault: true });
  showLogin();
  if (lastUuid && $("uuid")) $("uuid").value = lastUuid;
  await prefillIdentity();
  if (reason) msg($("loginMsg"), reason, false);
}

async function prefillIdentity() {
  try {
    const id = await loadIdentity();
    if ($("uuid") && id?.uuid && !$("uuid").value) $("uuid").value = id.uuid;
    if ($("email") && id?.email && !$("email").value) $("email").value = id.email;
    else if ($("email") && !$("email").value && rememberedEmail()) {
      $("email").value = rememberedEmail();
    }
  } catch {
    /* */
  }
}

function formatSyncTime(ms) {
  if (!ms || !Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return "Today, " + time;
  return d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + time;
}

function latestSyncMs(days, profile) {
  let max = 0;
  for (const d of days || []) {
    const t = Number(d.received_at_ms) || 0;
    if (t > max) max = t;
  }
  const p = Number(profile?.updated_at_ms) || 0;
  return Math.max(max, p);
}

function windowDays(days, n = 7) {
  if (!Array.isArray(days) || !days.length) return [];
  return days.length > n ? days.slice(-n) : days.slice();
}

function sumCounts(days) {
  const out = { asked: 0, right: 0, wrong: 0, skipped: 0 };
  for (const d of days || []) {
    const t = d.today || {};
    out.right += Number(t.right) || 0;
    out.wrong += Number(t.wrong) || 0;
    out.skipped += Number(t.skipped) || 0;
    out.asked +=
      (Number(t.asked) || 0) ||
      (Number(t.right) || 0) + (Number(t.wrong) || 0) + (Number(t.skipped) || 0);
  }
  return out;
}

function accuracyPct(right, wrong) {
  const den = right + wrong;
  if (!den) return null;
  return Math.round((100 * right) / den);
}

function dayKeyShift(dayKey, delta) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

/** Build last-N calendar rows from synced days; gaps are missing (not zero). */
function buildChartRows(days, n = 7) {
  const byDay = new Map();
  for (const d of days || []) {
    if (d?.day) byDay.set(d.day, d);
  }
  if (!byDay.size) return [];
  const keys = [...byDay.keys()].sort();
  const end = keys[keys.length - 1];
  const rows = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = dayKeyShift(end, -i);
    const rec = byDay.get(day);
    if (!rec) {
      rows.push({ day, missing: true, right: null, wrong: null, skipped: null, asked: null });
      continue;
    }
    const t = rec.today || {};
    const right = Number(t.right) || 0;
    const wrong = Number(t.wrong) || 0;
    const skipped = Number(t.skipped) || 0;
    const asked =
      Number(t.asked) || right + wrong + skipped;
    rows.push({ day, missing: false, right, wrong, skipped, asked });
  }
  return rows;
}

function redactStats(data) {
  if (!data || typeof data !== "object") return data;
  const clone = JSON.parse(JSON.stringify(data));
  if (clone.profile?.admin) {
    if (clone.profile.admin.email_hash != null) {
      clone.profile.admin.email_hash = "[redacted]";
    }
    delete clone.profile.admin.token;
  }
  delete clone.token;
  delete clone.authorization;
  return clone;
}

function setPill(el, text, kind) {
  el.textContent = text;
  el.className = "pill " + (kind || "unknown");
}

function fillCurationPolicy(policy) {
  const state = $("curationState");
  const box = $("curationCommunityOpen");
  const consent = $("curationCommunityConsent");
  const rules = $("curationRules");
  if (!policy || policy.ok === false) {
    if (state) state.textContent = "Curation preference could not be loaded. Community access stays closed until this succeeds.";
    return;
  }
  if (box) box.checked = policy.community_open !== false;
  if (consent) consent.checked = Boolean(policy.community_consent);
  if (rules && document.activeElement !== rules) rules.value = policy.rules || "";
  if (state) {
    state.textContent = policy.volunteer_eligible
      ? "Server state: sharing is on, community review is confirmed, and volunteers may see eligible requests."
      : "Server state: volunteers cannot see this tablet’s progress until sharing is on, community review is confirmed, and the switch is on.";
  }
  syncSelfCurationNote();
}

async function loadCurationPolicy() {
  const uuid = localStorage.getItem(UUID_KEY);
  if (!uuid) return;
  try {
    const policy = await api("/v1/admin/users/" + uuid + "/curation-policy");
    fillCurationPolicy(policy);
  } catch (e) {
    fillCurationPolicy({ ok: false });
    msg($("curationSaveMsg"), String(e.message || e));
  }
}

async function loadAgentTokenStatus() {
  const uuid = localStorage.getItem(UUID_KEY);
  const el = $("agentTokenStatus");
  if (!uuid || !el) return;
  try {
    const st = await api("/v1/admin/users/" + uuid + "/agent-token");
    el.textContent = st.active
      ? "Agent token active (" + st.prefix + "…). Create again to rotate."
      : "No agent token created yet.";
  } catch (e) {
    el.textContent = String(e.message || e);
  }
}

function syncSelfCurationNote() {
  const note = $("selfCurationNote");
  const box = $("curationCommunityOpen");
  if (!note || !box) return;
  note.classList.toggle("hidden", box.checked);
}

function fillCurrentSummary(profile) {
  const s = profile?.settings || {};
  $("currCurriculum").textContent = profile?.curriculum_id || "—";
  $("currLevel").textContent =
    s.curriculum_level != null ? String(s.curriculum_level) : "—";
  $("currMix").textContent = s.mix_curriculum_ids
    ? `${s.mix_curriculum_ids} @ ${s.mix_ask_pct ?? "?"}%`
    : "none";
}

function formatHistTime(ms) {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return String(ms);
  }
}

function renderProfileHistory(hist) {
  const list = $("profileHistoryList");
  if (!list) return;
  const commits = hist?.commits || [];
  if (!commits.length) {
    list.innerHTML =
      '<li class="hint">No tip history yet. Settings changes appear here after admin or register commits.</li>';
    return;
  }
  list.innerHTML = "";
  for (const c of commits) {
    const li = document.createElement("li");
    const meta = document.createElement("div");
    meta.className = "hist-meta";
    meta.textContent =
      formatHistTime(c.committed_at_ms) +
      (c.sha ? " · " + String(c.sha).slice(0, 7) : "");
    const sub = document.createElement("div");
    sub.className = "hist-subject";
    sub.textContent = c.subject || "(commit)";
    li.appendChild(meta);
    li.appendChild(sub);
    const changes = c.changes || [];
    if (changes.length) {
      const ul = document.createElement("ul");
      ul.className = "changes";
      for (const line of changes) {
        const item = document.createElement("li");
        item.textContent = line;
        ul.appendChild(item);
      }
      li.appendChild(ul);
    }
    list.appendChild(li);
  }
}

function redactDayBatch(rec) {
  if (!rec || typeof rec !== "object") return rec;
  const clone = JSON.parse(JSON.stringify(rec));
  if (clone.admin?.email_hash) clone.admin.email_hash = "[redacted]";
  delete clone.token;
  return clone;
}

function renderUploadedDays(days) {
  const list = $("uploadedDaysList");
  if (!list) return;
  const rows = Array.isArray(days) ? days.slice().reverse() : [];
  if (!rows.length) {
    list.innerHTML =
      '<li class="hint">No day batches uploaded yet. After the tablet syncs, each day file appears here.</li>';
    return;
  }
  list.innerHTML = "";
  for (const rec of rows) {
    const day = rec.day || "—";
    const t = rec.today || {};
    const asked = Number(t.asked) || 0;
    const right = Number(t.right) || 0;
    const wrong = Number(t.wrong) || 0;
    const skipped = Number(t.skipped) || 0;
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "day-toggle";
    btn.setAttribute("aria-expanded", "false");
    const title = document.createElement("div");
    title.className = "day-title";
    title.textContent = day;
    const meta = document.createElement("div");
    meta.className = "up-meta";
    meta.textContent =
      `asked ${asked} · right ${right} · wrong ${wrong} · skipped ${skipped}` +
      (rec.sync_count != null ? ` · sync #${rec.sync_count}` : "") +
      (rec.received_at_ms
        ? ` · received ${formatHistTime(rec.received_at_ms)}`
        : "");
    btn.appendChild(title);
    btn.appendChild(meta);
    const pre = document.createElement("pre");
    pre.className = "day-json hidden";
    pre.textContent = JSON.stringify(redactDayBatch(rec), null, 2);
    btn.addEventListener("click", () => {
      const open = pre.classList.toggle("hidden") === false;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    li.appendChild(btn);
    li.appendChild(pre);
    list.appendChild(li);
  }
}

async function refreshProfileHistory(uuid) {
  const list = $("profileHistoryList");
  if (!list) return;
  try {
    const hist = await api(
      "/v1/admin/users/" + uuid + "/profile/history?limit=40",
    );
    renderProfileHistory(hist);
    const commits = hist?.commits || [];
    let newest = 0;
    for (const c of commits) {
      const t = Number(c.committed_at_ms) || 0;
      if (t > newest) newest = t;
    }
    lastProfileHistoryAt = newest ? formatHistTime(newest) : "";
  } catch (e) {
    list.innerHTML =
      '<li class="hint">Could not load profile history: ' +
      String(e.message || e) +
      "</li>";
  }
}

function renderKpis(days, profile) {
  const rows = buildChartRows(days, 7);
  const synced = rows.filter((r) => !r.missing);
  const last = days?.length ? days[days.length - 1] : null;
  const t = last?.today || {};
  const askedToday = Number(t.asked) || 0;
  const totals = { asked: 0, right: 0, wrong: 0, skipped: 0 };
  for (const r of synced) {
    totals.asked += Number(r.asked) || 0;
    totals.right += Number(r.right) || 0;
    totals.wrong += Number(r.wrong) || 0;
    totals.skipped += Number(r.skipped) || 0;
  }
  const acc = accuracyPct(totals.right, totals.wrong);

  $("kpiTodayAsked").textContent = last ? String(askedToday) : "—";
  $("kpiTodayAskedHint").textContent = last?.day ? `Day ${last.day}` : "No sync yet";
  $("kpiAccuracy").textContent = acc == null ? "—" : acc + "%";
  $("kpiAccuracyHint").textContent =
    `${totals.right} right · ${totals.wrong} wrong (skips excluded)`;
  $("kpiLevel").textContent =
    profile?.settings?.curriculum_level != null
      ? "L" + profile.settings.curriculum_level
      : "—";
  $("kpiLevelHint").textContent = profile?.curriculum_id || "Last reported";
  $("kpiWindowAsked").textContent = days?.length ? String(totals.asked) : "—";
  $("kpiWindowAskedHint").textContent = days?.length
    ? `Last 7 days · ${synced.length} synced days`
    : "Last 7 days · synced days";
}

function renderChart(rows) {
  chartRows = rows;
  const empty = $("chartEmpty");
  const panel = $("chartPanel");
  if (!rows.length) {
    empty.classList.remove("hidden");
    panel.classList.add("hidden");
    return;
  }
  empty.classList.add("hidden");
  panel.classList.remove("hidden");

  const labels = rows.map((r) => r.day.slice(5));
  const right = rows.map((r) => (r.missing ? null : r.right));
  const wrong = rows.map((r) => (r.missing ? null : r.wrong));
  const skipped = rows.map((r) => (r.missing ? null : r.skipped));
  const present = rows.filter((r) => !r.missing);
  const totals = sumCounts(present.map((r) => ({ today: r })));
  $("chartSummary").textContent = present.length
    ? `${totals.asked} asks across ${present.length} reported days` +
      (rows.some((r) => r.missing) ? " (gaps = no report, not zero)" : "")
    : "";
  $("chartSub").textContent = "Last 7 days / questions asked";

  const canvas = $("activityChart");
  if (!canvas || typeof Chart === "undefined") return;
  if (activityChart) activityChart.destroy();
  activityChart = new Chart(canvas.getContext("2d"), {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Right",
          data: right,
          backgroundColor: "#39765B",
          borderRadius: 4,
          stack: "asks",
        },
        {
          label: "Wrong",
          data: wrong,
          backgroundColor: "#AD594B",
          borderRadius: 4,
          stack: "asks",
        },
        {
          label: "Skipped",
          data: skipped,
          backgroundColor: "#81958B",
          borderRadius: 4,
          stack: "asks",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 180,
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 12, font: { family: "Lato" } },
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              const v = ctx.parsed.y;
              if (v == null) return ctx.dataset.label + ": no report";
              return ctx.dataset.label + ": " + v;
            },
          },
        },
      },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: {
          stacked: true,
          beginAtZero: true,
          ticks: { precision: 0 },
          grid: { color: "rgba(36,59,54,0.08)" },
        },
      },
    },
  });
  renderDataTable(rows);
}

function renderDataTable(rows) {
  const body = $("dataTableBody");
  body.innerHTML = "";
  for (const r of rows) {
    const tr = document.createElement("tr");
    if (r.missing) {
      tr.innerHTML = `<td>${r.day}</td><td colspan="4" class="missing">No report</td>`;
    } else {
      tr.innerHTML = `<td>${r.day}</td><td>${r.right}</td><td>${r.wrong}</td><td>${r.skipped}</td><td>${r.asked}</td>`;
    }
    body.appendChild(tr);
  }
}

function renderDeviceCare(uuid, days) {
  const synced = latestDeviceModel(days);
  const known = KNOWN_UUID_MODELS[uuid];
  const family = familyMap()[uuid];
  const model = synced || known || family || "";
  const book = resolvePlaybook(model || "generic");

  $("deviceLabel").textContent = book.label;
  $("deviceBlurb").textContent = book.blurb;
  if (synced) {
    $("deviceSource").textContent = "Identified from anonymized sync: " + synced;
  } else if (known) {
    $("deviceSource").textContent =
      "Matched from this browser’s known tablet note (" + known + ").";
  } else {
    $("deviceSource").textContent =
      "Pick a device family so care tips stay relevant until the tablet syncs a coarse model.";
  }

  const fam = $("deviceFamily");
  if (fam) {
    if (synced && synced.includes("SM-X210")) fam.value = "Samsung SM-X210";
    else if (book.family === "samsung-tab") fam.value = family || "samsung-tab";
    else fam.value = family || book.family || "generic";
  }

  const list = $("careTips");
  list.innerHTML = "";
  for (const tip of book.tips) {
    const li = document.createElement("li");
    li.innerHTML = `<strong>${tip.title}</strong><p>${tip.body}</p>`;
    list.appendChild(li);
  }
}

function renderStatus(days, profile) {
  const last = days?.length ? days[days.length - 1] : null;
  const sched = last?.schedule || {};
  const syncMs = latestSyncMs(days, profile);
  const syncLabel = formatSyncTime(syncMs);
  lastSyncText = syncLabel || "";
  $("lastSyncLabel").textContent = syncLabel
    ? "Last sync: " + syncLabel
    : "Last sync: unknown";

  if (!last || sched.a11y == null) {
    setPill($("pillA11y"), "Accessibility unknown", "unknown");
  } else if (sched.a11y) {
    setPill($("pillA11y"), "Accessibility on", "on");
  } else {
    setPill($("pillA11y"), "Accessibility off", "off");
  }

  if (!last || sched.armed == null) {
    setPill($("pillArmed"), "Armed unknown", "unknown");
  } else if (sched.armed) {
    setPill($("pillArmed"), "Armed", "on");
  } else {
    setPill($("pillArmed"), "Not armed", "off");
  }

  const fresh = $("freshnessTitle");
  if (!syncMs) {
    setPill($("pillSync"), "Remote sync unknown", "unknown");
    if (fresh) fresh.textContent = "Waiting for the first update.";
  } else if (Date.now() - syncMs > STALE_MS) {
    setPill($("pillSync"), "Remote sync stale", "stale");
    if (fresh) fresh.textContent = "Last update is older than 36 hours.";
  } else {
    setPill($("pillSync"), "Remote sync recent", "on");
    if (fresh) fresh.textContent = "Recently heard from";
  }

  if (profile?.admin?.human_enabled) {
    setPill($("pillHuman"), "Parent linked", "on");
  } else if (profile?.admin) {
    setPill($("pillHuman"), "Parent not linked", "off");
  } else {
    setPill($("pillHuman"), "Parent link unknown", "unknown");
  }
}

function profileMatchesPatch(profile, patch) {
  if (!profile || !patch) return false;
  const s = profile.settings || {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === "curriculum_id") {
      if (profile.curriculum_id !== v) return false;
      continue;
    }
    if (v && typeof v === "object") {
      if (JSON.stringify(s[k] || {}) !== JSON.stringify(v)) return false;
      continue;
    }
    if (s[k] !== v) return false;
  }
  return true;
}

function renderQueueStatus(uuid, profile) {
  const el = $("queueStatus");
  const q = queueMap()[uuid];
  if (!q) {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  if (profileMatchesPatch(profile, q.patch)) {
    el.className = "queue-status applied";
    el.textContent =
      "Applied — tablet profile matches your queued overrides" +
      (q.jobId ? ` (job ${q.jobId}).` : ".");
    clearQueue(uuid);
    return;
  }
  const ageH = (Date.now() - (q.queuedAt || 0)) / 3600000;
  if (ageH > 36) {
    el.className = "queue-status not-applied";
    el.textContent =
      "Not applied yet — open QuizGate on the tablet with remote sharing on, then Refresh here.";
  } else {
    el.className = "queue-status queued";
    el.textContent =
      "Queued" +
      (q.jobId ? ` job ${q.jobId}` : "") +
      " — waiting for the tablet’s next profile pull.";
  }
}

function fillOverridePlaceholders(profile) {
  const s = profile?.settings || {};
  if ($("interval") && s.interval_ms != null) {
    $("interval").placeholder = String(Math.round(s.interval_ms / 60000));
  }
  if ($("jitter") && s.jitter_ms != null) {
    $("jitter").placeholder = String(Math.round(s.jitter_ms / 60000));
  }
  if ($("earnCap")) {
    $("earnCap").placeholder =
      s.time_earn_cap_minutes != null ? String(s.time_earn_cap_minutes) : "No change";
  }
  if ($("dayBarrier")) {
    $("dayBarrier").placeholder =
      s.stats_day_barrier_hour != null ? String(s.stats_day_barrier_hour) : "No change";
  }
  if ($("currLevelInput")) {
    $("currLevelInput").placeholder =
      s.curriculum_level != null ? String(s.curriculum_level) : "No change";
  }
  if ($("mixIds")) $("mixIds").placeholder = s.mix_curriculum_ids || "No change";
  if ($("mixPct")) {
    $("mixPct").placeholder = s.mix_ask_pct != null ? String(s.mix_ask_pct) : "No change";
  }
  if ($("hintDelay")) {
    $("hintDelay").placeholder =
      s.hint_delay_ms != null ? String(s.hint_delay_ms) : "No change";
  }
}

function showPanel(uuid) {
  $("loginView").classList.add("hidden");
  $("dashView").classList.remove("hidden");
  $("uuidShow").textContent = shortUuid(uuid);
  const nick = nickMap()[uuid] || "";
  $("nickname").value = nick;
  $("deviceTitle").textContent = nick || "Learning today";
  const family = familyMap()[uuid];
  if (family && $("deviceFamily")) $("deviceFamily").value = family;
  syncKeepSignedInButton();
  syncPasskeyButton();
  const page = sessionStorage.getItem("quizgate-device-handoff") ? "account" : parsePage();
  showPage(page);
  const desired = pageHref(page);
  if (location.pathname.replace(/\/+$/, "") !== desired.replace(/\/+$/, "")) {
    history.replaceState({ page }, "", desired);
  }
  refreshStats();
}

function showLogin() {
  teardownChat({ wipeHistory: false });
  $("loginView").classList.remove("hidden");
  $("dashView").classList.add("hidden");
  $("credentialsStep").classList.remove("hidden");
  $("otpStep").classList.add("hidden");
  syncKeepSignedInButton();
  const pk = $("btnPasskey");
  if (pk) pk.classList.add("hidden");
  const note = $("passkeyNote");
  if (note) note.classList.add("hidden");
  const loginHref = pageHref("login");
  if (location.pathname.replace(/\/+$/, "") !== loginHref.replace(/\/+$/, "") && location.pathname !== "/admin" && location.pathname !== "/") {
    history.replaceState({}, "", loginHref === "/" ? "/" : loginHref);
  }
}

async function refreshStats() {
  const uuid = localStorage.getItem(UUID_KEY);
  const out = $("statsOut");
  syncKeepSignedInButton();
  try {
    const data = await api("/v1/admin/users/" + uuid + "/stats");
    lastStats = data;
    const days = data.days || [];
    const profile = data.profile || {};
    renderKpis(days, profile);
    renderChart(buildChartRows(days, 7));
    renderDeviceCare(uuid, days);
    renderStatus(days, profile);
    fillCurrentSummary(profile);
    loadCurationPolicy();
    loadAgentTokenStatus();
    fillOverridePlaceholders(profile);
    renderQueueStatus(uuid, profile);
    renderUploadedDays(days);
    refreshProfileHistory(uuid);
    await refreshParentMcp();
    await ensureChatMounted(uuid);
    out.textContent = JSON.stringify(redactStats(data), null, 2);
    msg($("dashMsg"), "", true);
    if (isPersistentSession()) {
      const pk = await loadPasskeyMeta();
      msg(
        $("dashMsg"),
        pk?.credentialId
          ? "Trusted computer: permanent session + passkey vault unlock."
          : "Trusted computer: permanent session stored with a modern browser key (IndexedDB).",
        true,
      );
    }
    syncPasskeyButton();
  } catch (e) {
    if (e.status === 401 || e.code === "unauthorized") {
      await forceReauth("Session ended — sign in again with your email code.");
      return;
    }
    out.textContent = String(e.message || e);
    msg($("dashMsg"), String(e.message || e), false);
  }
}

function collectOverrides() {
  const body = {};
  const labels = {};
  const curriculum = $("curriculum").value.trim();
  if (curriculum) {
    body.curriculum_id = curriculum;
    labels.curriculum_id = "Curriculum → " + curriculum;
  }
  const interval = $("interval").value.trim();
  if (interval !== "") {
    body.interval_ms = Number(interval) * 60000;
    labels.interval_ms = "Interval → " + interval + " min";
  }
  const jitter = $("jitter").value.trim();
  if (jitter !== "") {
    body.jitter_ms = Number(jitter) * 60000;
    labels.jitter_ms = "Jitter → ±" + jitter + " min";
  }
  const perf = $("perf").value;
  if (perf) {
    body.performance_preference = perf;
    labels.performance_preference = "Performance → " + perf;
  }
  const earnCap = $("earnCap").value.trim();
  if (earnCap !== "") {
    body.time_earn_cap_minutes = Number(earnCap);
    labels.time_earn_cap_minutes = "Time-earn cap → " + earnCap + " min";
  }
  const dayBarrier = $("dayBarrier").value.trim();
  if (dayBarrier !== "") {
    body.stats_day_barrier_hour = Number(dayBarrier);
    labels.stats_day_barrier_hour = "Stats day barrier → " + dayBarrier;
  }
  const currLevel = $("currLevelInput").value.trim();
  if (currLevel !== "") {
    body.curriculum_level = Number(currLevel);
    labels.curriculum_level = "Curriculum level → " + currLevel;
  }
  const mixIds = $("mixIds").value.trim();
  if (mixIds) {
    body.mix_curriculum_ids = mixIds;
    labels.mix_curriculum_ids = "Mix packs → " + mixIds;
  }
  const mixPct = $("mixPct").value.trim();
  if (mixPct !== "") {
    body.mix_ask_pct = Number(mixPct);
    labels.mix_ask_pct = "Mix ask % → " + mixPct;
  }
  const autoLevel = $("autoLevel").value;
  if (autoLevel === "true") {
    body.auto_level_up = true;
    labels.auto_level_up = "Auto level-up → on";
  }
  if (autoLevel === "false") {
    body.auto_level_up = false;
    labels.auto_level_up = "Auto level-up → off";
  }
  const hintMode = $("hintMode").value;
  if (hintMode) {
    body.hint_mode = hintMode;
    labels.hint_mode = "Hint mode → " + hintMode;
  }
  const numFields = [
    ["levelAcc", "level_up_min_accuracy_pct", "Minimum accuracy %"],
    ["levelCorrect", "level_up_min_correct", "Minimum correct"],
    ["levelSkip", "level_up_max_skip_pct", "Maximum skipped %"],
    ["hintDelay", "hint_delay_ms", "Hint delay ms"],
    ["hintPulse", "hint_pulse_ms", "Hint pulse ms"],
    ["hintPeriod", "hint_period_ms", "Hint period ms"],
    ["hintStrong", "hint_strong_after_ms", "Stronger hints after ms"],
    ["hintBlocksAfter", "hint_blocks_after_ms", "Block hints after ms"],
  ];
  for (const [id, key, label] of numFields) {
    const raw = $(id)?.value?.trim();
    if (raw) {
      body[key] = Number(raw);
      labels[key] = label + " → " + raw;
    }
  }
  const hintBlocks = $("hintBlocks")?.value;
  if (hintBlocks === "true" || hintBlocks === "false") {
    body.hint_blocks_enabled = hintBlocks === "true";
    labels.hint_blocks_enabled = "Block hints → " + (hintBlocks === "true" ? "on" : "off");
  }
  const wrongLock = $("wrongLockMs")?.value?.trim();
  if (wrongLock) {
    body.wrongChoiceLockMs = Number(wrongLock);
    labels.wrongChoiceLockMs = "Wrong-choice lock → " + wrongLock + " ms";
  }
  const packMap = [
    ["packLevelTouch", "first-touch"],
    ["packLevelEarly", "early-ready"],
    ["packLevelAccess", "first-access"],
    ["packLevelMath", "basic-math"],
  ];
  const packLevels = {};
  for (const [id, pack] of packMap) {
    const raw = $(id)?.value?.trim();
    if (raw !== "" && raw != null) packLevels[pack] = Number(raw);
  }
  if (Object.keys(packLevels).length) {
    body.pack_levels = packLevels;
    labels.pack_levels =
      "Pack levels → " +
      Object.entries(packLevels)
        .map(([k, v]) => k + " L" + v)
        .join(", ");
  }
  return { body, labels };
}

async function sendOtp() {
  const el = $("loginMsg");
  try {
    $("btnOtp").disabled = true;
    const uuid = $("uuid").value.trim();
    const email = $("email").value.trim();
    await saveIdentity({ uuid, email });
    if (email) localStorage.setItem(EMAIL_KEY, email);
    const data = await api("/v1/admin/otp", {
      method: "POST",
      body: JSON.stringify({ uuid, email }),
    });
    $("otpId").value = data.otp_id;
    $("credentialsStep").classList.add("hidden");
    $("otpStep").classList.remove("hidden");
    resendUntil = Date.now() + RESEND_COOLDOWN_S * 1000;
    updateResendButton();
    msg(el, "Code sent if those details match a registered tablet.", true);
  } catch (e) {
    msg(
      el,
      e.message === "smtp_not_configured"
        ? "Server cannot send email yet — SMTP not configured."
        : "We could not verify this sign-in. Check the details on your tablet and try again.",
    );
  } finally {
    $("btnOtp").disabled = false;
  }
}

function updateResendButton() {
  const btn = $("btnResend");
  const left = Math.ceil((resendUntil - Date.now()) / 1000);
  if (left > 0) {
    btn.disabled = true;
    btn.textContent = "Resend code (" + left + "s)";
    setTimeout(updateResendButton, 1000);
  } else {
    btn.disabled = false;
    btn.textContent = "Resend code";
  }
}

function wire() {
  $("btnOtp").onclick = () => sendOtp();
  $("btnResend").onclick = async () => {
    if (Date.now() < resendUntil) return;
    await sendOtp();
  };
  $("btnChangeCreds").onclick = () => {
    $("otpStep").classList.add("hidden");
    $("credentialsStep").classList.remove("hidden");
    $("code").value = "";
    $("otpId").value = "";
    msg($("loginMsg"), "");
  };

  $("btnVerify").onclick = async () => {
    const el = $("loginMsg");
    try {
      const remember = Boolean($("rememberDevice")?.checked);
      const email = $("email").value.trim() || rememberedEmail();
      const data = await api("/v1/admin/verify", {
        method: "POST",
        body: JSON.stringify({
          otp_id: $("otpId").value,
          code: $("code").value.trim(),
          remember,
        }),
      });
      const persistent = Boolean(data.persistent || remember);
      await applySessionLocal({
        token: data.token,
        uuid: data.user_uuid,
        email,
        persistent,
      });
      showPanel(data.user_uuid);
      if (persistent && (await platformPasskeyAvailable())) {
        msg(
          $("dashMsg"),
          "Permanent session saved. You can Add passkey for Face ID / Windows Hello unlock.",
          true,
        );
      }
    } catch (e) {
      msg(
        el,
        "We could not verify this sign-in. Check the details on your tablet and try again.",
      );
    }
  };

  $("btnKeepSignedIn").onclick = async () => {
    const btn = $("btnKeepSignedIn");
    const el = $("dashMsg");
    try {
      btn.disabled = true;
      btn.textContent = "Saving…";
      const data = await api("/v1/admin/session/persist", { method: "POST", body: "{}" });
      await applySessionLocal({
        token: localStorage.getItem(TOKEN_KEY),
        uuid: localStorage.getItem(UUID_KEY),
        email: rememberedEmail() || $("email")?.value?.trim() || "",
        persistent: Boolean(data.persistent),
      });
      syncKeepSignedInButton();
      syncPasskeyButton();
      msg(
        el,
        data.already
          ? "Already kept signed in — vault refreshed on this computer."
          : "Kept signed in. Permanent ID stored with a browser crypto key. Sign out anytime.",
        true,
      );
    } catch (e) {
      if (e.status === 401 || e.code === "unauthorized") {
        await forceReauth("Session ended — sign in again with your email code.");
        return;
      }
      msg(el, String(e.message || e), false);
      btn.disabled = false;
      btn.textContent = "Keep signed in";
    }
  };

  $("btnPasskey").onclick = async () => {
    const btn = $("btnPasskey");
    const el = $("dashMsg");
    try {
      if (btn.dataset.mode === "remove") {
        await removePasskey();
        await syncPasskeyButton();
        msg(el, "Passkey removed from this computer.", true);
        return;
      }
      btn.disabled = true;
      btn.textContent = "Waiting…";
      await registerPasskey({
        uuid: localStorage.getItem(UUID_KEY),
        email: rememberedEmail(),
      });
      await syncPasskeyButton();
      msg(el, "Passkey saved. Next visit can unlock this vault with your device key.", true);
    } catch (e) {
      msg(el, e.name === "NotAllowedError" ? "Passkey canceled." : String(e.message || e), false);
      await syncPasskeyButton();
    } finally {
      btn.disabled = false;
    }
  };

  $("btnRefresh").onclick = () => refreshStats();
  $("btnSaveNick").onclick = () => {
    const uuid = localStorage.getItem(UUID_KEY);
    const name = $("nickname").value.trim();
    saveNickname(uuid, name);
    $("deviceTitle").textContent = name || "Your tablet, at a glance";
    msg($("dashMsg"), "Saved local nickname for this browser.", true);
  };
  $("deviceFamily").onchange = () => {
    const uuid = localStorage.getItem(UUID_KEY);
    saveFamily(uuid, $("deviceFamily").value);
    renderDeviceCare(uuid, lastStats?.days || []);
  };
  $("btnToggleTable").onclick = () => {
    const wrap = $("dataTableWrap");
    const open = wrap.classList.toggle("hidden") === false;
    $("btnToggleTable").setAttribute("aria-expanded", open ? "true" : "false");
    $("btnToggleTable").textContent = open ? "Hide data table" : "View data table";
  };

  $("btnReview").onclick = () => {
    const { body, labels } = collectOverrides();
    const el = $("saveMsg");
    if (!Object.keys(body).length) {
      msg(el, "Nothing to review — fill at least one override.");
      return;
    }
    pendingOverrides = body;
    const list = $("reviewList");
    list.innerHTML = "";
    for (const text of Object.values(labels)) {
      const li = document.createElement("li");
      li.textContent = text;
      list.appendChild(li);
    }
    $("reviewModal").classList.remove("hidden");
  };
  $("btnCancelReview").onclick = () => {
    pendingOverrides = null;
    $("reviewModal").classList.add("hidden");
  };
  $("btnConfirmSave").onclick = async () => {
    const el = $("saveMsg");
    const uuid = localStorage.getItem(UUID_KEY);
    const body = pendingOverrides;
    if (!body || !Object.keys(body).length) return;
    try {
      const data = await api("/v1/admin/users/" + uuid + "/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      saveQueue(uuid, body, data.job_id);
      $("reviewModal").classList.add("hidden");
      pendingOverrides = null;
      msg(el, "Queued job " + data.job_id + " — waiting for tablet pull.", true);
      renderQueueStatus(uuid, lastStats?.profile);
    } catch (e) {
      msg(el, String(e.message || e));
    }
  };

  document.addEventListener("click", (e) => {
    const task = e.target.closest("[data-device-task]");
    if (task && localStorage.getItem(TOKEN_KEY)) {
      e.preventDefault();
      showPage("account", { push: true });
      refreshFamily?.selectTask(task.dataset.deviceTask);
      $("familyHeading").scrollIntoView({ block: "start" });
      $("familyHeading").focus();
      return;
    }
    const a = e.target.closest("[data-nav]");
    if (!a) return;
    if (!localStorage.getItem(TOKEN_KEY)) return;
    e.preventDefault();
    showPage(a.dataset.nav, { push: true });
  });
  window.addEventListener("storage", (e) => {
    if (e.key === TOKEN_KEY && !e.newValue) {
      teardownChat({ wipeHistory: true });
      showLogin();
    }
  });
  window.addEventListener("popstate", () => {
    if (!localStorage.getItem(TOKEN_KEY)) {
      showLogin();
      return;
    }
    showPage(parsePage());
  });

  if ($("curationCommunityOpen")) {
    $("curationCommunityOpen").onchange = () => syncSelfCurationNote();
  }
  if ($("btnSaveCuration")) {
    $("btnSaveCuration").onclick = async () => {
      const el = $("curationSaveMsg");
      const uuid = localStorage.getItem(UUID_KEY);
      const communityOpen = Boolean($("curationCommunityOpen")?.checked);
      const communityConsent = Boolean($("curationCommunityConsent")?.checked);
      const rules = String($("curationRules")?.value || "");
      if (communityOpen && communityConsent) {
        const ok = window.confirm(
          "Community volunteers may review the shared learning information for this tablet and propose changes. They will not receive the family’s identity. Continue?",
        );
        if (!ok) return;
      }
      try {
        const data = await api("/v1/admin/users/" + uuid + "/curation-policy", {
          method: "PATCH",
          body: JSON.stringify({
            community_open: communityOpen,
            community_consent: communityConsent,
            rules,
          }),
        });
        fillCurationPolicy(data);
        msg(
          el,
          data.volunteer_eligible
            ? "Saved. Community volunteers may review eligible shared progress for this tablet."
            : "Saved. Volunteers cannot see this tablet’s progress with the current sharing, consent, and switch.",
          true,
        );
      } catch (e) {
        msg(el, String(e.message || e));
        loadCurationPolicy();
      }
    };
  }
  if ($("btnCreateAgentToken")) {
    $("btnCreateAgentToken").onclick = async () => {
      const uuid = localStorage.getItem(UUID_KEY);
      const once = $("agentTokenOnce");
      try {
        const data = await api("/v1/admin/users/" + uuid + "/agent-token", { method: "POST" });
        if (once) {
          once.classList.remove("hidden");
          once.textContent = "Copy this token into the connector settings now. It will not be shown again: " + data.token;
        }
        loadAgentTokenStatus();
      } catch (e) {
        msg($("curationSaveMsg"), String(e.message || e));
      }
    };
  }
  if ($("btnRevokeAgentToken")) {
    $("btnRevokeAgentToken").onclick = async () => {
      const uuid = localStorage.getItem(UUID_KEY);
      try {
        await api("/v1/admin/users/" + uuid + "/agent-token", { method: "DELETE" });
        const once = $("agentTokenOnce");
        if (once) {
          once.classList.add("hidden");
          once.textContent = "";
        }
        loadAgentTokenStatus();
      } catch (e) {
        msg($("curationSaveMsg"), String(e.message || e));
      }
    };
  }

  $("btnKeepSignedInAccount").onclick = () => $("btnKeepSignedIn").click();
  $("btnLogoutAccount").onclick = () => $("btnLogout").click();

  $("btnKeepLevel").onclick = () => {
    decisionView.keepLevel = true;
    renderNeedsYou();
    renderDecisions();
    onAdminSnapshot();
    msg($("dashMsg"), "Current level kept. No settings were written.", true);
  };
  $("btnDismissProposal").onclick = () => {
    decisionView.dismissed = true;
    renderNeedsYou();
    renderDecisions();
    onAdminSnapshot();
    msg($("dashMsg"), "Proposal dismissed in this session. No settings were written.", true);
  };
  $("btnDecideLater").onclick = () => {
    decisionView.deferred = true;
    renderDecisions();
    msg($("dashMsg"), "Decide later. No settings were written.", true);
  };

  $("btnCurateHealth").onclick = async () => {
    const el = $("curateHealthBody");
    try {
      const pub = await fetch(API + "/mcp?health=1").then((r) => r.json());
      lastHealth = await mcpCall("health");
      el.textContent =
        "Service is reachable" +
        (pub?.ok === false ? " with a warning" : "") +
        ". Account access checked. Pending jobs: " +
        String(lastHealth.pending_jobs ?? "shown when returned") +
        ".";
    } catch (e) {
      el.textContent = "Couldn't check connection.";
      msg($("dashMsg"), String(e.message || e), false);
    }
  };
  $("btnCuratePending").onclick = async () => {
    try {
      await refreshParentMcp();
    } catch (e) {
      if (e.status === 401) await forceReauth("Session ended — sign in again with your email code.");
      else msg($("dashMsg"), "Couldn't check pending jobs.", false);
    }
  };
  $("btnCurateRun").onclick = async () => {
    if (curateBusy) return;
    const btn = $("btnCurateRun");
    const el = $("curateRunMsg");
    let limit = Number($("curateLimit").value);
    if (!Number.isFinite(limit)) limit = 32;
    limit = Math.min(32, Math.max(1, Math.round(limit)));
    $("curateLimit").value = String(limit);
    const pendingNow = pendingCheck.status === "ok" ? pendingCheck.total : null;
    if (pendingNow === 0) {
      curateBusy = true;
      btn.disabled = true;
      try {
        await refreshStats();
        await loadPackGraph();
        const report = refreshBasicReport(0);
        $("curateBrief").textContent = formatBasicReport(report);
        msg(el, "No pending jobs. Basic curation report is ready.", true);
        renderDecisions();
        renderReadiness();
      } catch {
        msg(el, "Couldn't build the basic curation report. Refresh and try again.", false);
      } finally {
        curateBusy = false;
        btn.disabled = false;
      }
      return;
    }
    if (!curateArmed) {
      curateArmed = true;
      btn.textContent = "Confirm batch of " + limit;
      msg(el, "Process this batch? Routine jobs close without a tip. No standing settings change.", true);
      return;
    }
    curateArmed = false;
    btn.textContent = "Curate up to " + limit + " jobs";
    curateBusy = true;
    btn.disabled = true;
    msg(el, "Processing…", true);
    try {
      lastCuration = await mcpCall("curate_mine", { limit });
      await refreshParentMcp();
      await refreshStats();
      await loadPackGraph();
      const drained = lastCuration.drained;
      const report = refreshBasicReport(drained ?? 0);
      $("curateBrief").textContent = formatBasicReport(report);
      msg(el, "Batch finished. Pending jobs were refreshed.", true);
      renderDecisions();
      renderReadiness();
    } catch (e) {
      try {
        await refreshParentMcp();
      } catch {
        /* keep unknown */
      }
      msg(el, "Couldn't confirm result. Refresh pending jobs before trying again.", false);
    } finally {
      curateBusy = false;
      btn.disabled = false;
    }
  };

  $("btnLogout").onclick = async () => {
    teardownChat({ wipeHistory: true });
    try {
      await api("/v1/admin/session/logout", { method: "POST", body: "{}" });
    } catch {
      /* local clear still runs */
    }
    try {
      await clearAllTrusted();
    } catch {
      /* */
    }
    await clearLocalSession({ wipeVault: true });
    location.reload();
  };

  $("reviewModal").addEventListener("click", (e) => {
    if (e.target === $("reviewModal")) {
      pendingOverrides = null;
      $("reviewModal").classList.add("hidden");
    }
  });
}

async function boot() {
  const deviceCode = /^#pair=([a-f0-9]{24}|[2-9a-hj-np-z]{8})$/i.exec(location.hash)?.[1];
  if (deviceCode) {
    sessionStorage.setItem("quizgate-device-handoff", deviceCode);
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  wire();
  await prefillIdentity();

  // Prefer encrypted vault for permanent sessions.
  let session = null;
  try {
    session = await loadTrustedSession();
  } catch {
    session = null;
  }
  const lsToken = localStorage.getItem(TOKEN_KEY);
  const lsUuid = localStorage.getItem(UUID_KEY);
  if (session?.uuid && lsToken && lsUuid && lsUuid !== session.uuid) {
    try {
      await clearTrustedSession();
    } catch {
      /* */
    }
    session = null;
  }
  if (session?.token && session?.uuid && session.persistent) {
    const pk = await loadPasskeyMeta();
    if (pk?.credentialId) {
      try {
        const unlocked = await unlockWithPasskey();
        if (!unlocked.ok) {
          showLogin();
          msg(
            $("loginMsg"),
            unlocked.reason === "cancelled"
              ? "Passkey unlock canceled. Sign in with email code, or try again."
              : "Passkey unlock needed for this trusted computer.",
            false,
          );
          return;
        }
      } catch (e) {
        showLogin();
        msg(
          $("loginMsg"),
          e.name === "NotAllowedError"
            ? "Passkey unlock canceled."
            : "Could not unlock with passkey — use email code.",
          false,
        );
        return;
      }
    }
    await applySessionLocal(session);
    showPanel(session.uuid);
    return;
  }

  if (localStorage.getItem(TOKEN_KEY) && localStorage.getItem(UUID_KEY)) {
    showPanel(localStorage.getItem(UUID_KEY));
  } else {
    showLogin();
  }
}

boot();
