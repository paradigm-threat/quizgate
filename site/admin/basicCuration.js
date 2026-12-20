/** Scripted Parent Admin basic curation. No DOM, no secrets, no Nano. */

export const PACK_MAX_LEVEL = 3;
export const MASTERY_ACCURACY_EXCLUSIVE = 90;
export const DEFAULT_MIN_CORRECT = 5;

/** Repo ladder used when index.json cannot be loaded. */
export const DEFAULT_PACK_GRAPH = {
  "first-touch": { next: "early-ready", prev: null },
  "early-ready": { next: "first-access", prev: "first-touch" },
  "first-access": { next: "basic-math", prev: "early-ready" },
  "basic-math": { next: "math-upper", prev: "first-access" },
};

export function parseMixIds(raw) {
  return String(raw || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export function graphFromIndex(index) {
  const out = {};
  const rows = Array.isArray(index?.curricula) ? index.curricula : [];
  for (const row of rows) {
    const id = String(row?.id || "").trim();
    if (!id) continue;
    out[id] = {
      next: row.next ? String(row.next) : null,
      prev: row.prev ? String(row.prev) : null,
    };
  }
  return Object.keys(out).length ? out : { ...DEFAULT_PACK_GRAPH };
}

export function remainingCurriculumIds(activeId, mixIds) {
  const ids = [];
  const active = String(activeId || "").trim();
  if (active) ids.push(active);
  for (const id of parseMixIds(Array.isArray(mixIds) ? mixIds.join(",") : mixIds)) {
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

function countNum(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizePackCounts(raw) {
  if (!raw || typeof raw !== "object") return null;
  const asked = countNum(raw.asked ?? raw.shown);
  const right = countNum(raw.right ?? raw.correct);
  const wrong = countNum(raw.wrong);
  const skipped = countNum(raw.skipped);
  if (asked == null && right == null && wrong == null && skipped == null) return null;
  return {
    asked: asked ?? 0,
    right: right ?? 0,
    wrong: wrong ?? 0,
    skipped: skipped ?? 0,
    first_try: countNum(raw.first_try ?? raw.firstTry) ?? 0,
    missed: countNum(raw.missed) ?? 0,
  };
}

function emptyCounts() {
  return { asked: 0, right: 0, wrong: 0, skipped: 0, first_try: 0, missed: 0 };
}

function addCounts(into, counts) {
  into.asked += counts.asked;
  into.right += counts.right;
  into.wrong += counts.wrong;
  into.skipped += counts.skipped;
  into.first_try += counts.first_try || 0;
  into.missed += counts.missed || 0;
}

/** Sum a per-day count map (by_curriculum, by_template, by_format) across days. */
export function mergeCountMap(days, field) {
  if (!Array.isArray(days) || !days.length) return null;
  const out = {};
  let saw = false;
  for (const day of days) {
    const map = day?.[field];
    if (!map || typeof map !== "object") continue;
    for (const [id, raw] of Object.entries(map)) {
      const counts = normalizePackCounts(raw);
      if (!id || !counts) continue;
      saw = true;
      const cur = out[id] || emptyCounts();
      addCounts(cur, counts);
      out[id] = cur;
    }
  }
  return saw && Object.keys(out).length ? out : null;
}

export function mergeByCurriculum(days) {
  return mergeCountMap(days, "by_curriculum");
}

function sortedDays(stats) {
  const days = Array.isArray(stats?.days) ? stats.days.slice() : [];
  days.sort((a, b) => String(a?.day || "").localeCompare(String(b?.day || "")));
  return days;
}

function countsFromFields(raw) {
  if (!raw || typeof raw !== "object") return null;
  const asked = countNum(raw.asked ?? raw.shown);
  const right = countNum(raw.right ?? raw.correct);
  const wrong = countNum(raw.wrong);
  const skipped = countNum(raw.skipped);
  if (asked == null && right == null && wrong == null && skipped == null) return null;
  return {
    asked: asked ?? 0,
    right: right ?? 0,
    wrong: wrong ?? 0,
    skipped: skipped ?? 0,
    first_try: countNum(raw.first_try ?? raw.firstTry) ?? 0,
    missed: countNum(raw.missed) ?? 0,
  };
}

function allZero(counts) {
  return (
    counts &&
    counts.asked === 0 &&
    counts.right === 0 &&
    counts.wrong === 0 &&
    counts.skipped === 0
  );
}

/** Same basis as levelUpPolicy.mjs: first_try / (first_try + missed), else right / taps. */
export function answeredAccuracyPct(counts) {
  if (!counts) return null;
  const firstTry = Number(counts.first_try) || 0;
  const missed = Number(counts.missed) || 0;
  if (firstTry + missed > 0) return (100 * firstTry) / (firstTry + missed);
  const right = Number(counts.right) || 0;
  const wrong = Number(counts.wrong) || 0;
  const answered = right + wrong;
  if (answered <= 0) return null;
  return (100 * right) / answered;
}

function answeredCount(counts) {
  const firstTry = Number(counts.first_try) || 0;
  const missed = Number(counts.missed) || 0;
  if (firstTry + missed > 0) return firstTry + missed;
  return (Number(counts.right) || 0) + (Number(counts.wrong) || 0);
}

export function skipsOk(counts) {
  if (!counts) return false;
  const skipped = Number(counts.skipped) || 0;
  const answered = answeredCount(counts);
  return answered + skipped > 0 && skipped <= answered;
}

export function masteryPass(counts) {
  if (!counts) return false;
  const right = Number(counts.right) || 0;
  if (right < DEFAULT_MIN_CORRECT) return false;
  const acc = answeredAccuracyPct(counts);
  if (acc == null || !(acc > MASTERY_ACCURACY_EXCLUSIVE)) return false;
  return skipsOk(counts);
}

export function rateSummary(label, counts) {
  if (!counts) return label + ": unknown";
  const asked = counts.asked;
  const right = counts.right;
  const wrong = counts.wrong;
  const skipped = counts.skipped;
  const acc = answeredAccuracyPct(counts);
  const perQ = (Number(counts.first_try) || 0) + (Number(counts.missed) || 0) > 0;
  const accText = acc == null
    ? "unknown"
    : Math.round(acc) + (perQ ? "% first-try accuracy" : "% answered accuracy");
  return (
    label +
    ": asked " +
    asked +
    ", right " +
    right +
    ", wrong " +
    wrong +
    ", skipped " +
    skipped +
    " (" +
    accText +
    ")"
  );
}

function windowCounts(stats) {
  const days = sortedDays(stats);
  if (days.length) {
    const out = emptyCounts();
    let saw = false;
    for (const day of days) {
      const t = countsFromFields(day?.today);
      if (!t) continue;
      saw = true;
      addCounts(out, t);
    }
    if (saw) return out;
  }
  const w = countsFromFields(stats?.window);
  if (!w) return null;
  if (!days.length && allZero(w)) return null;
  return w;
}

function todayCounts(stats) {
  const days = sortedDays(stats);
  for (let i = days.length - 1; i >= 0; i--) {
    const t = countsFromFields(days[i]?.today);
    if (t) return t;
  }
  return null;
}

function levelUpEligible(counts, settings) {
  if (!counts) return false;
  const minAcc = Number(settings?.level_up_min_accuracy_pct);
  const minCorrect = Number(settings?.level_up_min_correct);
  const accNeed = Number.isFinite(minAcc) && minAcc >= 1 ? minAcc : 75;
  const correctNeed = Number.isFinite(minCorrect) && minCorrect >= 1 ? minCorrect : DEFAULT_MIN_CORRECT;
  const right = Number(counts.right) || 0;
  const acc = answeredAccuracyPct(counts);
  return right >= correctNeed && acc != null && acc >= accNeed && skipsOk(counts);
}

export const HINT_MIN_SHOWN = 8;
export const HINT_FRUSTRATING_BELOW_PCT = 40;
export const HINT_STRONG_AT_OR_ABOVE_PCT = 85;

function hintsFromMap(map, prefix) {
  const out = [];
  if (!map || typeof map !== "object") return out;
  for (const [id, raw] of Object.entries(map)) {
    const c = normalizePackCounts(raw);
    if (!id || !c || c.asked < HINT_MIN_SHOWN) continue;
    const acc = answeredAccuracyPct(c);
    if (acc == null) continue;
    if (acc < HINT_FRUSTRATING_BELOW_PCT) out.push("frustrating:" + prefix + id);
    else if (acc >= HINT_STRONG_AT_OR_ABOVE_PCT) out.push("strong:" + prefix + id);
  }
  return out;
}

/**
 * Curation hints from window rollups: which ask templates / render formats are
 * frustrating (<40% first-try, >= 8 shown) or strong (>= 85%). Hints only; SI/parent decide.
 * Templates are bare tokens (frustrating:next_in_sequence); formats are prefixed
 * (frustrating:format:equation).
 * @param {{by_template?: object, by_format?: object}} window
 */
export function deriveContentHints(window) {
  return [
    ...hintsFromMap(window?.by_template, ""),
    ...hintsFromMap(window?.by_format, "format:"),
  ];
}

export function analyzeBasicCuration({ stats, graph, pendingDrained } = {}) {
  const packGraph = graph && Object.keys(graph).length ? graph : DEFAULT_PACK_GRAPH;
  const profile = stats?.profile || {};
  const settings = profile.settings || {};
  const activeId = String(profile.curriculum_id || stats?.curriculum_id || "").trim();
  const mixIds = parseMixIds(settings.mix_curriculum_ids);
  const remaining = remainingCurriculumIds(activeId, mixIds);
  const today = todayCounts(stats);
  const window = windowCounts(stats);
  const byPack = mergeByCurriculum(stats?.days);
  const levelRaw = settings.curriculum_level;
  const level = Number.isFinite(Number(levelRaw)) ? Math.max(0, Math.floor(Number(levelRaw))) : 0;

  const bumpCounts = today || window;
  let nextLevel = null;
  let bump = "no bump";
  if (!bumpCounts) {
    bump = "unknown";
  } else if (level >= PACK_MAX_LEVEL) {
    bump = "no bump";
  } else if (levelUpEligible(bumpCounts, settings)) {
    nextLevel = Math.min(PACK_MAX_LEVEL, level + 1);
    bump = "recommend level " + nextLevel;
  }

  let mixAdd = null;
  let mixRemove = [];
  let curriculum = "no curriculum change";
  let packMastery = byPack ? "known" : "unknown";

  if (!byPack || !Object.keys(byPack).length) {
    packMastery = "unknown";
    curriculum = "pack-level mastery is unknown";
  } else {
    const activeCounts = activeId ? normalizePackCounts(byPack[activeId]) : null;
    const nextId = activeId && packGraph[activeId] ? packGraph[activeId].next : null;
    if (nextId && !remaining.includes(nextId) && masteryPass(activeCounts)) {
      mixAdd = nextId;
    }
    for (const id of mixIds) {
      if (id === activeId) continue;
      const after = remaining.filter((x) => x !== id);
      if (after.length < 1) continue;
      if (masteryPass(normalizePackCounts(byPack[id]))) mixRemove.push(id);
    }
    if (remaining.length <= 1) mixRemove = [];
    if (mixAdd && mixRemove.length) {
      curriculum = "recommend add mix " + mixAdd + "; recommend remove mix " + mixRemove.join(", ");
    } else if (mixAdd) {
      curriculum = "recommend add mix " + mixAdd;
    } else if (mixRemove.length) {
      curriculum = "recommend remove mix " + mixRemove.join(", ");
    } else if (remaining.length <= 1) {
      curriculum = "keep current curriculum";
    }
  }

  const proposalPresent = Boolean(nextLevel != null || mixAdd || mixRemove.length);
  return {
    today,
    window,
    byPack,
    packMastery,
    activeId: activeId || null,
    mixIds,
    remaining,
    level,
    nextLevel,
    bump,
    mixAdd,
    mixRemove,
    curriculum,
    pendingDrained: pendingDrained ?? null,
    proposalPresent,
    next_level: nextLevel,
    next_curriculum_id: mixAdd,
    mix_add: mixAdd,
    mix_remove: mixRemove,
  };
}

export function formatBasicReport(report) {
  if (!report) return "Basic curation could not run.";
  const lines = [
    rateSummary("Today", report.today),
    rateSummary("Recent window", report.window),
    "Level: " + (report.bump === "unknown" ? "unknown" : report.bump) + ".",
    "Curriculum: " + report.curriculum + ".",
  ];
  if (report.pendingDrained != null) {
    lines.push("Pending jobs processed: " + report.pendingDrained + ".");
  }
  if (report.proposalPresent) lines.push("Review in Decisions. Nothing changes until you confirm.");
  else lines.push("No settings proposal from this run.");
  return lines.join(" ");
}

export function nanoFactsFromReport(report) {
  if (!report) return { report: "none" };
  return {
    today: report.today,
    window: report.window,
    bump: report.bump,
    next_level: report.nextLevel,
    curriculum: report.curriculum,
    mix_add: report.mixAdd,
    mix_remove: report.mixRemove,
    remaining: report.remaining,
    pack_mastery: report.packMastery,
    pending_drained: report.pendingDrained,
    proposal: report.proposalPresent,
  };
}

export function buildNanoPrompt(question, facts) {
  return (
    "You help a parent review anonymized QuizGate counts. Use only these facts: " +
    JSON.stringify(facts) +
    ". Do not invent numbers. Do not ask for credentials. Do not apply settings. " +
    "Parent question: " +
    String(question || "")
  );
}
