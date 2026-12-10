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

let activityChart = null;
let lastStats = null;
let chartRows = [];
let pendingOverrides = null;
let resendUntil = 0;

function $(id) {
  return document.getElementById(id);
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
  } catch (e) {
    list.innerHTML =
      '<li class="hint">Could not load profile history: ' +
      String(e.message || e) +
      "</li>";
  }
}

function renderKpis(days, profile) {
  const win = windowDays(days, 7);
  const last = days?.length ? days[days.length - 1] : null;
  const t = last?.today || {};
  const askedToday = Number(t.asked) || 0;
  const totals = sumCounts(win);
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
  $("kpiWindowAsked").textContent = String(totals.asked);
  $("kpiWindowAskedHint").textContent = `${win.length} synced days in window`;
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

  if (!syncMs) {
    setPill($("pillSync"), "Remote sync unknown", "unknown");
  } else if (Date.now() - syncMs > STALE_MS) {
    setPill($("pillSync"), "Remote sync stale", "stale");
  } else {
    setPill($("pillSync"), "Remote sync recent", "on");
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
  $("curriculum").placeholder = profile?.curriculum_id || "No change";
  if (s.interval_ms != null) {
    $("interval").placeholder = String(Math.round(s.interval_ms / 60000));
  }
  if (s.jitter_ms != null) {
    $("jitter").placeholder = String(Math.round(s.jitter_ms / 60000));
  }
  $("earnCap").placeholder =
    s.time_earn_cap_minutes != null ? String(s.time_earn_cap_minutes) : "No change";
  $("dayBarrier").placeholder =
    s.stats_day_barrier_hour != null ? String(s.stats_day_barrier_hour) : "No change";
  $("currLevelInput").placeholder =
    s.curriculum_level != null ? String(s.curriculum_level) : "No change";
  $("mixIds").placeholder = s.mix_curriculum_ids || "No change";
  $("mixPct").placeholder =
    s.mix_ask_pct != null ? String(s.mix_ask_pct) : "No change";
}

function showPanel(uuid) {
  $("loginView").classList.add("hidden");
  $("dashView").classList.remove("hidden");
  $("topActionsLogin").classList.add("hidden");
  $("topActionsDash").classList.remove("hidden");
  $("uuidShow").textContent = shortUuid(uuid);
  const nick = nickMap()[uuid] || "";
  $("nickname").value = nick;
  $("deviceTitle").textContent = nick || "Your tablet, at a glance";
  syncKeepSignedInButton();
  syncPasskeyButton();
  refreshStats();
}

function showLogin() {
  $("loginView").classList.remove("hidden");
  $("dashView").classList.add("hidden");
  $("topActionsLogin").classList.remove("hidden");
  $("topActionsDash").classList.add("hidden");
  $("credentialsStep").classList.remove("hidden");
  $("otpStep").classList.add("hidden");
  syncKeepSignedInButton();
  const pk = $("btnPasskey");
  if (pk) pk.classList.add("hidden");
  const note = $("passkeyNote");
  if (note) note.classList.add("hidden");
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
    fillOverridePlaceholders(profile);
    renderQueueStatus(uuid, profile);
    renderUploadedDays(days);
    refreshProfileHistory(uuid);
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

  $("btnLogout").onclick = async () => {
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
