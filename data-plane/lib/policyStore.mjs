/**
 * Private per-UUID curation policy. Not written to the tip, device profile,
 * catalogs, or volunteer responses.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isUuid, loadProfile } from "./userStore.mjs";
import {
  parseCurationFlag,
  sanitizeCurationRules,
} from "./curationPolicy.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

export function policyRoot() {
  return process.env.QUIZGATE_POLICY_DIR || join(__dirname, "../.data/policy");
}

function policyPath(uuid) {
  return join(policyRoot(), `${String(uuid).toLowerCase()}.json`);
}

function auditPath() {
  return join(policyRoot(), "audit.jsonl");
}

function sharingFromProfile(uuid) {
  const profile = loadProfile(uuid);
  return Boolean(profile?.remote_ai || profile?.admin?.ai_enabled);
}

export function defaultPolicy(uuid) {
  return {
    user_uuid: String(uuid).toLowerCase(),
    // Historical shares remain sharing-on until the tablet withdraws.
    // Volunteer consent stays false until the parent confirms the new disclosure.
    sharing_enabled: sharingFromProfile(uuid),
    community_consent: false,
    community_open: true,
    rules: "",
    updated_at_ms: 0,
    actor: null,
  };
}

export function policyFileExists(uuid) {
  return isUuid(uuid) && existsSync(policyPath(uuid));
}

export function loadPolicy(uuid) {
  if (!isUuid(uuid)) return null;
  const fp = policyPath(uuid);
  if (!existsSync(fp)) return defaultPolicy(uuid);
  try {
    const raw = JSON.parse(readFileSync(fp, "utf8"));
    const base = defaultPolicy(uuid);
    const consent = parseCurationFlag(raw.community_consent);
    const open = parseCurationFlag(raw.community_open);
    const sharing = parseCurationFlag(raw.sharing_enabled);
    return {
      ...base,
      sharing_enabled: sharing == null ? base.sharing_enabled : sharing,
      community_consent: consent === true,
      community_open: open !== false,
      rules: sanitizeCurationRules(raw.rules),
      updated_at_ms: Number(raw.updated_at_ms) || 0,
      actor: raw.actor || null,
    };
  } catch {
    return null;
  }
}

export function volunteerEligible(uuid) {
  const policy = loadPolicy(uuid);
  if (!policy) return false;
  return Boolean(
    policy.sharing_enabled && policy.community_consent && policy.community_open,
  );
}

export function publicParentPolicy(uuid) {
  const policy = loadPolicy(uuid);
  if (!policy) {
    return {
      ok: false,
      error: "policy_unavailable",
      sharing_enabled: false,
      community_consent: false,
      community_open: false,
      rules: "",
      volunteer_eligible: false,
    };
  }
  return {
    ok: true,
    sharing_enabled: policy.sharing_enabled,
    community_consent: policy.community_consent,
    community_open: policy.community_open,
    rules: policy.rules,
    volunteer_eligible: volunteerEligible(uuid),
    updated_at_ms: policy.updated_at_ms,
    self_curation_required: !policy.community_open,
  };
}

function appendAudit(event) {
  mkdirSync(policyRoot(), { recursive: true });
  const line = JSON.stringify({
    at_ms: Date.now(),
    ...event,
  });
  writeFileSync(auditPath(), `${line}\n`, { flag: "a" });
}

export function savePolicy(uuid, patch = {}, actor = "human_admin") {
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  const current = loadPolicy(uuid);
  if (!current) throw new Error("policy_unavailable");
  const next = { ...current, user_uuid: String(uuid).toLowerCase() };
  if (Object.prototype.hasOwnProperty.call(patch, "sharing_enabled")) {
    const flag = parseCurationFlag(patch.sharing_enabled);
    if (flag === null) throw new Error("invalid_sharing_enabled");
    next.sharing_enabled = flag;
    if (!flag) {
      next.community_consent = false;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "community_consent")) {
    const flag = parseCurationFlag(patch.community_consent);
    if (flag === null) throw new Error("invalid_community_consent");
    next.community_consent = flag;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "community_open")) {
    const flag = parseCurationFlag(patch.community_open);
    if (flag === null) throw new Error("invalid_community_open");
    next.community_open = flag;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "rules")) {
    if (patch.rules != null && typeof patch.rules !== "string") {
      throw new Error("invalid_rules");
    }
    next.rules = sanitizeCurationRules(patch.rules);
  }
  if (next.community_open && next.community_consent && !next.sharing_enabled) {
    throw new Error("sharing_required");
  }
  next.updated_at_ms = Date.now();
  next.actor = actor;
  mkdirSync(policyRoot(), { recursive: true });
  const dest = policyPath(uuid);
  const tmp = `${dest}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, dest);
  appendAudit({
    kind: "policy_update",
    user_uuid: next.user_uuid,
    actor,
    sharing_enabled: next.sharing_enabled,
    community_consent: next.community_consent,
    community_open: next.community_open,
    rules_len: next.rules.length,
  });
  return next;
}

export function recordSharingState(uuid, enabled, actor = "tablet") {
  return savePolicy(uuid, { sharing_enabled: Boolean(enabled) }, actor);
}
