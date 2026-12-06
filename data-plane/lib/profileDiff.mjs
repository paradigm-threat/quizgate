/**
 * Safe tip profile changelogs for git commit messages / admin history.
 * Never includes email_hash, tokens, or other secrets.
 */

function fmtVal(v) {
  if (v === undefined) return "(none)";
  if (v === null) return "null";
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}

function pushChange(out, key, before, after) {
  const a = fmtVal(before);
  const b = fmtVal(after);
  if (a === b) return;
  out.push(`${key}: ${a} → ${b}`);
}

/**
 * @param {object|null|undefined} before
 * @param {object|null|undefined} after
 * @returns {string[]} human-readable change lines (no leading dashes)
 */
export function diffProfileSummary(before, after) {
  const out = [];
  const b = before && typeof before === "object" ? before : {};
  const a = after && typeof after === "object" ? after : {};

  pushChange(out, "curriculum_id", b.curriculum_id, a.curriculum_id);
  pushChange(out, "remote_ai", b.remote_ai, a.remote_ai);

  const bs = b.settings && typeof b.settings === "object" ? b.settings : {};
  const as = a.settings && typeof a.settings === "object" ? a.settings : {};
  const settingKeys = new Set([...Object.keys(bs), ...Object.keys(as)]);
  for (const key of [...settingKeys].sort()) {
    pushChange(out, `settings.${key}`, bs[key], as[key]);
  }

  const br = b.readiness && typeof b.readiness === "object" ? b.readiness : {};
  const ar = a.readiness && typeof a.readiness === "object" ? a.readiness : {};
  pushChange(out, "readiness.score", br.score, ar.score);
  pushChange(out, "readiness.next_curriculum_id", br.next_curriculum_id, ar.next_curriculum_id);

  const ba = b.admin && typeof b.admin === "object" ? b.admin : {};
  const aa = a.admin && typeof a.admin === "object" ? a.admin : {};
  pushChange(out, "admin.ai_enabled", ba.ai_enabled, aa.ai_enabled);
  pushChange(out, "admin.human_enabled", ba.human_enabled, aa.human_enabled);
  // email_hash intentionally omitted — presence only
  const hadHash = Boolean(ba.email_hash);
  const hasHash = Boolean(aa.email_hash);
  if (hadHash !== hasHash) {
    pushChange(out, "admin.has_email", hadHash, hasHash);
  }
  pushChange(out, "admin.last_actor", ba.last_actor, aa.last_actor);

  return out;
}

/**
 * Build a multi-line git commit message with optional changelog body.
 * @param {string} subject first line
 * @param {string[]} changes from diffProfileSummary
 */
export function formatCommitMessage(subject, changes) {
  const head = String(subject || "").trim() || "batch: update profile";
  if (!changes || !changes.length) return head;
  return `${head}\n\n${changes.map((c) => `- ${c}`).join("\n")}`;
}
