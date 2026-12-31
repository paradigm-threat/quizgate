#!/usr/bin/env node
/**
 * QuizGate batch SI — sole permanent writer of quizgate-users tip.
 * Drains Intake queue; day-batches live on Bunny inbox (local mirror optional).
 * Routine progress_sync / intake_gather never tip-commit — SI merges standing
 * profile changes intentionally (admin_settings / remote_register, or
 * QUIZGATE_BATCH_APPLY_TIP=1 after review).
 */
import { fileURLToPath } from "node:url";
import {
  listPending,
  listPendingAll,
  listPendingForUuid,
  leaseJob,
  completeJob,
  pendingCount,
  pendingCountForUuid,
} from "../lib/queue.mjs";
import { fleetMayProcessJob } from "../lib/curationPolicy.mjs";
import {
  SERVICE_ID,
  isUuid,
  loadProfile,
  emptyProfile,
  commitUserFiles,
  publishRemotes,
} from "../lib/userStore.mjs";
import { checkInbox, planAdminEmailAction } from "../lib/inboundMail.mjs";
import { evaluateLevelUp } from "../lib/levelUpPolicy.mjs";
import {
  DEFAULT_PACK_GRAPH,
  analyzeBasicCuration,
} from "../../site/admin/basicCuration.js";
import { sendParentRegisteredEmail, smtpConfigured } from "../lib/mail.mjs";
import { normalizeEmail } from "../lib/emailHash.mjs";
import { familyStore } from "../lib/familyStore.mjs";
import { diffProfileSummary, formatCommitMessage } from "../lib/profileDiff.mjs";

export function scoreReadiness(today, recentQuiz, settings = {}, ctx = {}) {
  const asked = Number(today?.asked || 0);
  const right = Number(today?.right || 0);
  const wrong = Number(today?.wrong || 0);
  const skipped = Number(today?.skipped || 0);
  const firstTry = Number(today?.first_try ?? today?.firstTry ?? 0);
  const missed = Number(today?.missed || 0);
  const levelUp = evaluateLevelUp(
    { asked, right, wrong, skipped, first_try: firstTry, missed },
    settings || {},
  );
  // ONE accuracy basis for readiness and level-up: `score` starts from
  // level_up.observed.accuracy_pct / 100, whose basis is accuracy_basis
  // (first_try_per_question when first_try/missed exist, else right_over_taps =
  // right / (right + wrong)). It used to fall back to right / asked here, which silently
  // disagreed with accuracy_pct (49% vs 35%) while accuracy_basis claimed right_over_taps.
  const rate = levelUp.observed.accuracy_pct / 100;
  const reasons = [];
  let score = rate;
  if (asked >= 20 && rate >= 0.85) {
    reasons.push("high_accuracy_volume");
    score = Math.min(1, score + 0.1);
  } else if (asked < 5) {
    reasons.push("insufficient_samples");
    score = Math.min(score, 0.3);
  } else {
    reasons.push("building_mastery");
  }
  reasons.push(...levelUp.reasons);
  // Soft: thresholds met → hint next level; SI may still withhold (document why).
  const analysis = analyzeBasicCuration({
    stats: {
      profile: {
        curriculum_id: ctx.curriculum_id || null,
        settings: settings || {},
      },
      window: today
        ? { asked, right, wrong, skipped, first_try: firstTry, missed }
        : undefined,
      days: today
        ? [
            {
              today: { asked, right, wrong, skipped, first_try: firstTry, missed },
              by_curriculum: ctx.by_curriculum || undefined,
            },
          ]
        : [],
    },
    graph: ctx.graph || DEFAULT_PACK_GRAPH,
  });
  const nextLevel = analysis.nextLevel;
  if (levelUp.eligible && nextLevel != null) reasons.push("eligible_next_level");
  const next = analysis.mix_add || null;
  if (next) reasons.push("ready_next_curriculum");
  if (analysis.mix_remove?.length) reasons.push("mastered_mix_remove");
  if (analysis.packMastery === "unknown") reasons.push("pack_mastery_unknown");
  return {
    score,
    next_curriculum_id: next,
    next_level: nextLevel,
    mix_add: analysis.mix_add,
    mix_remove: analysis.mix_remove,
    keep_curriculum: analysis.curriculum === "keep current curriculum",
    pack_mastery: analysis.packMastery,
    level_up: levelUp,
    reasons,
    accuracy_basis: levelUp.accuracy_basis,
    // score = accuracy_pct / 100 on accuracy_basis, +0.1 at >=20 asked & >=85%, capped at 0.3
    // under 5 asked (see reasons). Never right / asked.
    accuracy_pct: levelUp.observed.accuracy_pct,
    score_basis: levelUp.accuracy_basis,
    // recent_quiz only exists on the tip drain path; day-batch (live) callers omit it.
    ...(Array.isArray(recentQuiz) ? { recent_n: recentQuiz.length } : {}),
  };
}

function proposeProgressProfile(job) {
  const uuid = job.user_uuid;
  const p = job.payload || {};
  const existing = loadProfile(uuid);
  const isNew = !existing;
  const profile = existing ? structuredClone(existing) : emptyProfile(uuid);
  // Score from job payload (Bunny day-batch already uploaded by Intake).
  const before = JSON.stringify({
    curriculum_id: profile.curriculum_id,
    settings: profile.settings,
    content_hints: profile.content_hints || [],
  });
  const readiness = scoreReadiness(p.today, p.recent_quiz, profile.settings || {}, {
    curriculum_id: p.curriculum_id || profile.curriculum_id,
    by_curriculum: p.by_curriculum || null,
  });
  profile.updated_at_ms = Date.now();
  profile.readiness = readiness;
  if (p.curriculum_id) profile.curriculum_id = p.curriculum_id;
  if (readiness.next_curriculum_id) {
    profile.content_hints = [
      ...(profile.content_hints || []).slice(-8),
      `consider:${readiness.next_curriculum_id}`,
    ];
  }
  if (readiness.next_level != null) {
    profile.content_hints = [
      ...(profile.content_hints || []).slice(-8),
      `consider_level:${readiness.next_level}`,
    ];
    // Propose only: curriculum_level never changes here. Parents confirm in Parent Admin;
    // the gateway analyzer also writes users/<uuid>/analysis.json with the same proposal.
    readiness.reasons.push("level_up_proposed");
  }
  const asked = Number(p.today?.asked || 0);
  const right = Number(p.today?.right || 0);
  const wrong = Number(p.today?.wrong || 0);
  const answered = right + wrong;
  const answeredRate = answered > 0 ? right / answered : 1;
  if (answered >= 5 && answeredRate < 0.5) {
    profile.settings.interval_ms = 2_700_000; // 45m
    profile.settings.jitter_ms = 900_000;
    readiness.reasons.push("slow_frequency_low_answered_accuracy");
  } else if (p.interval_ms && p.jitter_ms) {
    profile.settings.interval_ms = Number(p.interval_ms);
    profile.settings.jitter_ms = Number(p.jitter_ms);
  }
  if (p.performance?.preference) {
    profile.settings.performance_preference = p.performance.preference;
  }

  const after = JSON.stringify({
    curriculum_id: profile.curriculum_id,
    settings: profile.settings,
    content_hints: profile.content_hints || [],
  });
  const standingChanged = isNew || before !== after;
  return {
    uuid,
    profile,
    readiness,
    standingChanged,
    payload_ref: p.payload_ref || null,
    storage: p.storage || null,
  };
}

function applyProgressSync(job) {
  const uuid = job.user_uuid;
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  const proposal = proposeProgressProfile(job);
  // Default: never tip-commit from routine sync — batches stay on Bunny.
  // Set QUIZGATE_BATCH_APPLY_TIP=1 only after intentional SI review.
  const applyTip = process.env.QUIZGATE_BATCH_APPLY_TIP === "1";
  if (!applyTip || !proposal.standingChanged) {
    return {
      tip_commit: false,
      done_empty: true,
      readiness: proposal.readiness,
      curriculum_id: proposal.profile.curriculum_id,
      settings: proposal.profile.settings,
      proposal: {
        standing_changed: proposal.standingChanged,
        curriculum_id: proposal.profile.curriculum_id,
        settings: proposal.profile.settings,
        content_hints: proposal.profile.content_hints || [],
        readiness: proposal.readiness,
      },
      payload_ref: proposal.payload_ref,
      storage: proposal.storage,
    };
  }

  const beforeTip = loadProfile(uuid);
  commitUserFiles(
    uuid,
    { "profile.json": JSON.stringify(proposal.profile, null, 2) + "\n" },
    formatCommitMessage(
      `batch: progress_sync ${uuid}`,
      diffProfileSummary(beforeTip, proposal.profile),
    ),
    SERVICE_ID,
  );
  return {
    tip_commit: true,
    done_empty: false,
    readiness: proposal.readiness,
    curriculum_id: proposal.profile.curriculum_id,
    settings: proposal.profile.settings,
    payload_ref: proposal.payload_ref,
    storage: proposal.storage,
  };
}

function applyIntakeGather(job) {
  /** Gather ack only — day-batch already on Bunny; no tip mutation. */
  const p = job.payload || {};
  return {
    ok: true,
    tip_commit: false,
    done_empty: true,
    payload_ref: p.payload_ref || null,
    storage: p.storage || null,
    day: p.day || null,
  };
}

function applyContentResearch(job) {
  /** Propose content hints; tip only when QUIZGATE_BATCH_APPLY_TIP=1. */
  const uuid = job.user_uuid;
  const hints = [
    job.kind === "photo" ? "safe_study_visual" : "safe_study_audio",
    "original_safe_content_stub",
  ];
  if (process.env.QUIZGATE_BATCH_APPLY_TIP !== "1") {
    return {
      ok: true,
      tip_commit: false,
      done_empty: true,
      proposal: { content_hints: hints },
    };
  }
  const profile = loadProfile(uuid) || emptyProfile(uuid);
  profile.updated_at_ms = Date.now();
  profile.content_hints = [
    ...(profile.content_hints || []).slice(-10),
    ...hints,
  ];
  commitUserFiles(
    uuid,
    { "profile.json": JSON.stringify(profile, null, 2) + "\n" },
    `batch: content_research ${uuid}`,
    SERVICE_ID,
  );
  return { ok: true, tip_commit: true, hints: profile.content_hints.slice(-3) };
}

async function applyRemoteRegister(job) {
  const uuid = job.user_uuid;
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  const before = loadProfile(uuid) || emptyProfile(uuid);
  const profile = JSON.parse(JSON.stringify(before));
  const prevWelcomeHash = profile.admin?.welcome_sent_for_hash || null;
  profile.updated_at_ms = Date.now();
  const store = familyStore();
  const prior = profile.admin?.email_hash || null;
  const nextHash = store
    ? store.reserveEmail(uuid, prior, job.email_hash)
    : job.email_hash || prior;
  profile.remote_ai = Boolean(job.ai_enabled);
  profile.admin = {
    ...(profile.admin || {}),
    ai_enabled: Boolean(job.ai_enabled),
    human_enabled: store ? Boolean(nextHash) : Boolean(job.human_enabled && nextHash),
    email_hash: nextHash,
    updated_at_ms: Date.now(),
  };
  commitUserFiles(
    uuid,
    { "profile.json": JSON.stringify(profile, null, 2) + "\n" },
    formatCommitMessage(
      `batch: remote_register ${uuid}`,
      diffProfileSummary(before, profile),
    ),
    SERVICE_ID,
  );

  // Welcome mail after tip has email_hash. notify_email is queue-only (never tip).
  // Send once per hash (welcome_sent_for_hash); re-register with same email won't spam.
  let welcome_email = null;
  const notify = normalizeEmail(job.notify_email || "");
  const shouldWelcome =
    Boolean(notify && notify.includes("@")) &&
    Boolean(nextHash) &&
    Boolean(profile.admin?.human_enabled) &&
    prevWelcomeHash !== nextHash;
  if (shouldWelcome) {
    if (!smtpConfigured()) {
      welcome_email = { ok: false, error: "smtp_not_configured" };
    } else {
      try {
        const sent = await sendParentRegisteredEmail(notify, { uuid });
        welcome_email = { ok: true, messageId: sent.messageId };
        const beforeWelcome = JSON.parse(JSON.stringify(profile));
        profile.admin.welcome_sent_for_hash = nextHash;
        profile.updated_at_ms = Date.now();
        commitUserFiles(
          uuid,
          { "profile.json": JSON.stringify(profile, null, 2) + "\n" },
          formatCommitMessage(
            `batch: remote_register welcome_sent ${uuid}`,
            diffProfileSummary(beforeWelcome, profile),
          ),
          SERVICE_ID,
        );
      } catch (err) {
        // Tip already committed — do not fail the job solely for mail.
        welcome_email = { ok: false, error: String(err?.message || err) };
        console.error("welcome_email_failed", uuid, err?.message || err);
      }
    }
  } else if (notify && prevWelcomeHash === nextHash) {
    welcome_email = { ok: true, skipped: "already_sent_for_hash" };
  }

  return { ok: true, tip_commit: true, admin: profile.admin, welcome_email };
}

function applyAdminSettings(job) {
  const uuid = job.user_uuid;
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  const before = loadProfile(uuid) || emptyProfile(uuid);
  const profile = JSON.parse(JSON.stringify(before));
  const patch = job.patch || {};
  profile.updated_at_ms = Date.now();
  if (patch.curriculum_id) profile.curriculum_id = String(patch.curriculum_id);
  profile.settings = profile.settings || {};
  if (patch.interval_ms != null) profile.settings.interval_ms = Number(patch.interval_ms);
  if (patch.jitter_ms != null) profile.settings.jitter_ms = Number(patch.jitter_ms);
  if (patch.performance_preference) {
    profile.settings.performance_preference = String(patch.performance_preference);
  }
  if (patch.time_earn_cap_minutes != null && patch.time_earn_cap_minutes !== "") {
    const n = Number(patch.time_earn_cap_minutes);
    if (Number.isFinite(n) && n >= 1) {
      profile.settings.time_earn_cap_minutes = Math.min(Math.floor(n), 180);
    }
  }
  // Only persist overrides; omit/blank → device uses StatsDayPolicy default (5).
  if (patch.stats_day_barrier_hour != null && patch.stats_day_barrier_hour !== "") {
    const n = Number(patch.stats_day_barrier_hour);
    if (Number.isFinite(n) && n >= 0 && n <= 23) {
      profile.settings.stats_day_barrier_hour = Math.floor(n);
    }
  }
  if (patch.curriculum_level != null && patch.curriculum_level !== "") {
    const n = Number(patch.curriculum_level);
    if (Number.isFinite(n) && n >= 0 && n <= 99) {
      profile.settings.curriculum_level = Math.floor(n);
    }
  }
  if (patch.level_up_min_accuracy_pct != null && patch.level_up_min_accuracy_pct !== "") {
    const n = Number(patch.level_up_min_accuracy_pct);
    if (Number.isFinite(n) && n >= 1 && n <= 100) {
      profile.settings.level_up_min_accuracy_pct = Math.floor(n);
    }
  }
  if (patch.level_up_min_correct != null && patch.level_up_min_correct !== "") {
    const n = Number(patch.level_up_min_correct);
    if (Number.isFinite(n) && n >= 1 && n <= 10_000) {
      profile.settings.level_up_min_correct = Math.floor(n);
    }
  }
  if (patch.level_up_max_skip_pct != null && patch.level_up_max_skip_pct !== "") {
    const n = Number(patch.level_up_max_skip_pct);
    if (Number.isFinite(n) && n >= 0 && n <= 100) {
      profile.settings.level_up_max_skip_pct = Math.floor(n);
    }
  }
  if (patch.hint_mode != null && patch.hint_mode !== "") {
    const m = String(patch.hint_mode).trim().toLowerCase();
    if (m === "off" || m === "until_first_correct" || m === "always") {
      profile.settings.hint_mode = m;
    }
  }
  for (const key of [
    "hint_delay_ms",
    "hint_pulse_ms",
    "hint_period_ms",
    "hint_strong_after_ms",
    "hint_blocks_after_ms",
  ]) {
    if (patch[key] != null && patch[key] !== "") {
      const n = Number(patch[key]);
      if (Number.isFinite(n) && n >= 0 && n <= 120_000) {
        profile.settings[key] = Math.floor(n);
      }
    }
  }
  if (patch.hint_blocks_enabled != null && patch.hint_blocks_enabled !== "") {
    profile.settings.hint_blocks_enabled = Boolean(patch.hint_blocks_enabled);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "wrongChoiceLockMs")) {
    const raw = patch.wrongChoiceLockMs;
    // 0 / null / blank clears the tip override so the device uses pack default.
    if (raw == null || raw === "" || Number(raw) === 0) {
      delete profile.settings.wrongChoiceLockMs;
    } else {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) {
        profile.settings.wrongChoiceLockMs = Math.min(10_000, Math.max(200, Math.floor(n)));
      }
    }
  }
  if (patch.mix_curriculum_ids != null && patch.mix_curriculum_ids !== "") {
    profile.settings.mix_curriculum_ids = String(patch.mix_curriculum_ids)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .join(",");
  }
  if (Object.prototype.hasOwnProperty.call(patch, "mix_weights")) {
    // pack:weight CSV, weight 1..100; malformed entries dropped (empty → equal split).
    if (patch.mix_weights == null || patch.mix_weights === "") {
      // Empty string so the tablet pull overwrites leftover variety weights.
      profile.settings.mix_weights = "";
    } else {
      const parts = [];
      for (const raw of String(patch.mix_weights).split(",")) {
        const m = /^\s*([a-z0-9][a-z0-9_-]{0,63})\s*:\s*(\d{1,3})\s*$/i.exec(raw);
        if (!m) continue;
        const n = Math.min(100, Math.max(1, Number(m[2])));
        parts.push(`${m[1]}:${n}`);
      }
      profile.settings.mix_weights = parts.join(",");
    }
  }
  if (patch.mix_ask_pct != null && patch.mix_ask_pct !== "") {
    const n = Number(patch.mix_ask_pct);
    if (Number.isFinite(n) && n >= 1 && n <= 99) {
      profile.settings.mix_ask_pct = Math.floor(n);
    }
  }
  if (patch.auto_level_up != null && patch.auto_level_up !== "") {
    profile.settings.auto_level_up = Boolean(patch.auto_level_up);
  }
  if (patch.pack_levels && typeof patch.pack_levels === "object") {
    const next = { ...(profile.settings.pack_levels || {}) };
    for (const [packId, level] of Object.entries(patch.pack_levels)) {
      if (level == null || level === "") {
        delete next[packId];
      } else {
        next[packId] = level;
      }
    }
    profile.settings.pack_levels = next;
  }
  if (Array.isArray(patch.content_hints)) {
    profile.content_hints = patch.content_hints.slice(-20);
  }
  profile.admin = {
    ...(profile.admin || {}),
    last_human_patch_at_ms: Date.now(),
    last_actor: job.actor || "human_admin",
  };
  commitUserFiles(
    uuid,
    { "profile.json": JSON.stringify(profile, null, 2) + "\n" },
    formatCommitMessage(
      `batch: admin_settings ${uuid}`,
      diffProfileSummary(before, profile),
    ),
    SERVICE_ID,
  );
  return {
    ok: true,
    tip_commit: true,
    settings: profile.settings,
    curriculum_id: profile.curriculum_id,
  };
}

async function processLeasedJobs(jobs) {
  const results = [];
  for (const job of jobs) {
    const leased = leaseJob(job.id, SERVICE_ID);
    if (!leased) continue;
    try {
      let result;
      if (leased.type === "progress_sync") result = applyProgressSync(leased);
      else if (leased.type === "intake_gather") result = applyIntakeGather(leased);
      else if (leased.type === "realtime_followup") result = applyContentResearch(leased);
      else if (leased.type === "remote_register") {
        result = await applyRemoteRegister(leased);
      }
      else if (leased.type === "admin_settings") result = applyAdminSettings(leased);
      else result = { skipped: true, type: leased.type };
      completeJob(leased.id, result);
      results.push({ id: leased.id, type: leased.type, ok: true, result });
    } catch (err) {
      completeJob(leased.id, { ok: false, error: String(err?.message || err) });
      results.push({
        id: leased.id,
        type: leased.type,
        ok: false,
        error: String(err?.message || err),
      });
    }
  }
  if (
    results.some((r) => r.ok && r.result?.tip_commit === true) &&
    process.env.QUIZGATE_PUBLISH_REMOTES
  ) {
    try {
      publishRemotes();
    } catch (err) {
      console.error("publish_failed", err?.message || err);
    }
  }
  return results;
}

export async function drainOnce(limit = 8) {
  const cap = Math.min(64, Math.max(1, Number(limit) || 8));
  const eligible = [];
  for (const job of listPendingAll()) {
    if (!fleetMayProcessJob(job)) continue;
    eligible.push(job);
    if (eligible.length >= cap) break;
  }
  const results = await processLeasedJobs(eligible);
  return { drained: results.length, pending_left: pendingCount(), results };
}

/**
 * Parent-scoped drain: only jobs whose {@code user_uuid} matches.
 * Same tip rules as {@link drainOnce} (routine jobs default done_empty).
 */
export async function drainOnceForUuid(userUuid, limit = 8) {
  const uuid = String(userUuid || "").toLowerCase();
  const cap = Math.min(32, Math.max(1, Number(limit) || 8));
  const pending = listPendingForUuid(uuid, cap);
  const results = await processLeasedJobs(pending);
  return {
    drained: results.length,
    user_uuid: uuid,
    pending_left: pendingCountForUuid(uuid),
    results,
  };
}

/**
 * Optional inbox poll (same Maildir as relay-ops). Does not apply admin changes yet —
 * only reports UUID-bearing messages for future admin-email-to-batch.
 */
export function pollInboundInbox() {
  if (process.env.QUIZGATE_BATCH_CHECK_INBOX !== "1") return null;
  try {
    const inbox = checkInbox({
      unreadOnly: true,
      quizgateOnly: process.env.QUIZGATE_BATCH_INBOX_QUIZGATE_ONLY !== "0",
      withBody: true,
    });
    const plans = (inbox.messages || []).map((m) => ({
      id: m.id,
      subject: m.subject,
      ...planAdminEmailAction(m),
    }));
    return { ...inbox, plans, applied: false };
  } catch (err) {
    return { ok: false, error: String(err?.message || err), applied: false };
  }
}

async function main() {
  const limit = Number(process.env.QUIZGATE_BATCH_LIMIT || 16);
  const out = await drainOnce(limit);
  const inbox = pollInboundInbox();
  if (inbox) out.inbound_mail = inbox;
  console.log(JSON.stringify(out, null, 2));
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
