/**
 * Volunteer discovery uses opaque request IDs. Raw UUIDs stay off volunteer payloads.
 */
import { createHmac, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { listPending } from "./queue.mjs";
import { isCommunityCurationJob } from "./curationPolicy.mjs";
import { volunteerEligible, policyRoot, loadPolicy } from "./policyStore.mjs";
import { listDayBatchesForUuid } from "./dayBatch.mjs";

const LEASE_MS = 4 * 60 * 60 * 1000;

function pepper() {
  return (
    process.env.QUIZGATE_VOLUNTEER_PEPPER?.trim() ||
    process.env.QUIZGATE_FEEDBACK_PEPPER?.trim() ||
    "quizgate-volunteer-dev-pepper"
  );
}

export function requestIdForJob(job) {
  return createHmac("sha256", pepper())
    .update(`${job.id}:${job.user_uuid}:${job.type}`)
    .digest("hex")
    .slice(0, 32);
}

function leaseDir() {
  const d = join(policyRoot(), "leases");
  mkdirSync(d, { recursive: true });
  return d;
}

function proposalDir() {
  const d = join(policyRoot(), "proposals");
  mkdirSync(d, { recursive: true });
  return d;
}

function readLease(requestId) {
  const fp = join(leaseDir(), `${requestId}.json`);
  if (!existsSync(fp)) return null;
  try {
    const rec = JSON.parse(readFileSync(fp, "utf8"));
    if (Number(rec.expires_at_ms) < Date.now()) return null;
    return rec;
  } catch {
    return null;
  }
}

function eligibleJobs() {
  const out = [];
  for (const job of listPending(Number.MAX_SAFE_INTEGER)) {
    if (!isCommunityCurationJob(job)) continue;
    const uuid = String(job.user_uuid || "").toLowerCase();
    if (!volunteerEligible(uuid)) continue;
    out.push(job);
  }
  return out;
}

export function listVolunteerRequests(limit = 32) {
  const cap = Math.min(64, Math.max(1, Number(limit) || 32));
  return eligibleJobs()
    .slice(0, cap)
    .map((job) => ({
      request_id: requestIdForJob(job),
      kind: "family_curation_review",
      job_type: job.type,
      claimed: Boolean(readLease(requestIdForJob(job))),
    }));
}

export function resolveVolunteerRequest(requestId) {
  const want = String(requestId || "").trim();
  if (!/^[0-9a-f]{32}$/.test(want)) return null;
  for (const job of eligibleJobs()) {
    if (requestIdForJob(job) === want) return job;
  }
  return null;
}

export function minimizedVolunteerView(job) {
  const uuid = String(job.user_uuid || "").toLowerCase();
  if (!volunteerEligible(uuid)) return { error: "not_eligible" };
  const policy = loadPolicy(uuid);
  const days = listDayBatchesForUuid(uuid, 7).map((d) => ({
    day: d.day,
    asked: d.today?.asked ?? null,
    first_try: d.today?.first_try ?? null,
    missed: d.today?.missed ?? null,
    skipped: d.today?.skipped ?? null,
  }));
  return {
    request_id: requestIdForJob(job),
    kind: "family_curation_review",
    job_type: job.type,
    days,
    standing_instructions: policy?.rules || "",
    note: "De-identified family progress for review. No Device UUID, email, or child name. Catalog question text is not a recording of the child.",
  };
}

export function claimVolunteerRequest(requestId, curator = "volunteer") {
  const job = resolveVolunteerRequest(requestId);
  if (!job) return { ok: false, error: "not_eligible" };
  const existing = readLease(requestId);
  if (existing && existing.curator !== curator) {
    return { ok: false, error: "already_claimed" };
  }
  const rec = {
    request_id: requestId,
    curator,
    claimed_at_ms: Date.now(),
    expires_at_ms: Date.now() + LEASE_MS,
  };
  writeFileSync(join(leaseDir(), `${requestId}.json`), `${JSON.stringify(rec, null, 2)}\n`);
  return { ok: true, ...rec };
}

export function submitVolunteerProposal(requestId, body = {}, curator = "volunteer") {
  const job = resolveVolunteerRequest(requestId);
  if (!job) return { ok: false, error: "not_eligible" };
  const lease = readLease(requestId);
  if (!lease) return { ok: false, error: "claim_required" };
  const rationale = String(body.rationale || "").trim().slice(0, 2000);
  if (rationale.length < 3) return { ok: false, error: "rationale_required" };
  const rec = {
    id: randomBytes(8).toString("hex"),
    request_id: requestId,
    curator,
    rationale,
    recommendation: String(body.recommendation || "").trim().slice(0, 2000),
    created_at_ms: Date.now(),
    status: "pending_parent",
  };
  writeFileSync(
    join(proposalDir(), `${rec.id}.json`),
    `${JSON.stringify(rec, null, 2)}\n`,
  );
  return { ok: true, proposal_id: rec.id, status: rec.status };
}

export function listParentProposals(uuid) {
  const out = [];
  const dir = proposalDir();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const rec = JSON.parse(readFileSync(join(dir, name), "utf8"));
      const job = resolveVolunteerRequest(rec.request_id);
      if (job && String(job.user_uuid).toLowerCase() === String(uuid).toLowerCase()) {
        out.push({
          proposal_id: rec.id,
          request_id: rec.request_id,
          rationale: rec.rationale,
          recommendation: rec.recommendation,
          created_at_ms: rec.created_at_ms,
          status: rec.status,
        });
      }
    } catch {
      /* skip */
    }
  }
  return out;
}
