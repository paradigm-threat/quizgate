/**
 * Per-UUID curation policy. Missing fields mean community curation is open.
 * Standing rules are plain text for whoever curates that tablet.
 */
import { volunteerEligible, loadPolicy, policyFileExists } from "./policyStore.mjs";


export const CURATION_RULES_MAX = 4000;

const COMMUNITY_JOB_TYPES = new Set([
  "progress_sync",
  "intake_gather",
  "realtime_followup",
]);

export function parseCurationFlag(value) {
  if (value === true) return true;
  if (value === false) return false;
  return null;
}

export function sanitizeCurationRules(raw) {
  if (raw == null) return "";
  const text = String(raw).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (ch === "\n" || ch === "\t" || code >= 32) out += ch;
  }
  return out.trim().slice(0, CURATION_RULES_MAX);
}

/**
 * Parent-facing policy from the private store. Missing community_open stays true;
 * volunteer access still requires sharing + consent.
 */
export function readCurationPolicy(uuidOrProfile) {
  const uuid =
    typeof uuidOrProfile === "string"
      ? uuidOrProfile
      : uuidOrProfile?.user_uuid;
  const policy = uuid ? loadPolicy(uuid) : null;
  if (!policy) {
    return {
      community_open: false,
      community_consent: false,
      sharing_enabled: false,
      rules: "",
      self_curation_required: true,
      volunteer_eligible: false,
    };
  }
  return {
    community_open: policy.community_open,
    community_consent: policy.community_consent,
    sharing_enabled: policy.sharing_enabled,
    rules: policy.rules,
    self_curation_required: !policy.community_open,
    volunteer_eligible: volunteerEligible(uuid),
  };
}

export function policyForUuid(uuid) {
  return readCurationPolicy(uuid);
}

export function isCommunityCurationJob(job) {
  return COMMUNITY_JOB_TYPES.has(String(job?.type || ""));
}

/**
 * Fleet drain may process family progress jobs only while sharing is on and
 * the parent has not required self-curation. Volunteer disclosure still needs
 * separate community consent.
 */
export function fleetMayProcessJob(job) {
  if (!isCommunityCurationJob(job)) return true;
  const uuid = String(job?.user_uuid || "").toLowerCase();
  if (!uuid) return true;
  if (!policyFileExists(uuid)) return true;
  const policy = loadPolicy(uuid);
  if (!policy) return false;
  return Boolean(policy.sharing_enabled && policy.community_open);
}
