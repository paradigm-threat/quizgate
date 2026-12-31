import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ALIAS = "reviews@quizgate.app";
const SHA = /^[a-f0-9]{64}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SCOPES = new Set(["practice", "scheduled-unlock", "practice-and-unlock"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const result = (status, body) => ({ status, body });
const fail = (status, error) => result(status, { error });
const clean = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const limitOf = (value) => Math.min(100, Math.max(1, Number.parseInt(value || "50", 10) || 50));

function constantMatch(a, b) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function createCurriculumReview({
  dir, catalogDir, ownerToken = "", mailReady = false, now = () => new Date().toISOString(),
}) {
  const enabled = Boolean(dir && ownerToken.length >= 32);
  const statePath = dir && join(dir, "review.json");
  const inbox = dir && join(dir, "requests");

  function read() {
    return existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8"))
      : { applicants: {}, reviewers: {}, reviews: [], decisions: [] };
  }

  function save(state) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const temp = join(dir, `.review-${randomUUID()}`);
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
    renameSync(temp, statePath);
  }

  function applicantFiles() {
    if (!existsSync(inbox)) return [];
    return readdirSync(inbox).filter((name) => /^[a-f0-9]{64}\.json$/.test(name)).flatMap((name) => {
      const mail = JSON.parse(readFileSync(join(inbox, name), "utf8"));
      if (mail.to !== ALIAS || !EMAIL.test(mail.from) || typeof mail.receivedAt !== "string") return [];
      return [{ id: name.slice(0, -5), from: mail.from, subject: clean(mail.subject, 200),
        message: clean(mail.message, 8000), receivedAt: mail.receivedAt }];
    });
  }

  function reviewerFor(state, token) {
    const tokenHash = digest(token);
    return Object.values(state.reviewers).find((person) => person.active && constantMatch(person.tokenHash, tokenHash));
  }

  function version(body) {
    if (!ID.test(body.pack || "") || !Number.isSafeInteger(body.version) || body.version < 1
        || !SHA.test(body.sha256 || "")) return null;
    const path = join(catalogDir, "packs", `${body.pack}-v${body.version}-asks.json`);
    if (!existsSync(path)) return null;
    const published = JSON.parse(readFileSync(path, "utf8"));
    if (published.pack_id !== body.pack || published.pack_version !== body.version
        || published.content_sha256 !== body.sha256) return null;
    return published;
  }

  function versions(pack) {
    if (!ID.test(pack || "")) return fail(400, "invalid_curriculum");
    const path = join(catalogDir, "packs");
    if (!existsSync(path)) return fail(503, "curriculum_catalog_unavailable");
    const prefix = `${pack}-v`;
    return result(200, { versions: readdirSync(path).flatMap((name) => {
      if (!name.startsWith(prefix)) return [];
      const version = /^(\d+)-asks\.json$/.exec(name.slice(prefix.length));
      return version ? [Number(version[1])] : [];
    }).sort((a, b) => b - a) });
  }

  function history(url) {
    if (!enabled) return result(200, { reviews: [], next: null });
    const pack = url.searchParams.get("pack");
    const version = url.searchParams.get("version");
    const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") || "0", 10) || 0);
    const limit = limitOf(url.searchParams.get("limit"));
    const matches = read().reviews.filter((r) => (!pack || r.pack === pack) && (!version || String(r.version) === version));
    return result(200, { reviews: matches.slice(offset, offset + limit), next: matches.length > offset + limit ? offset + limit : null });
  }

  function queue(state) {
    const latest = new Map();
    for (const request of applicantFiles()) {
      const key = request.from.toLowerCase();
      if (!latest.has(key) || request.receivedAt > latest.get(key).receivedAt) latest.set(key, request);
    }
    return [...latest.values()].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).map((request) => {
      const decision = state.applicants[request.from];
      return { ...request, status: decision?.status || "received", updatedAt: decision?.updatedAt || null };
    });
  }

  function decide(state, body) {
    const application = queue(state).find((r) => r.id === body.id);
    if (!application) return fail(404, "request_not_found");
    if (!["replied", "declined", "approved", "revoked"].includes(body.decision)) return fail(400, "invalid_decision");
    const email = application.from;
    const existing = state.applicants[email];
    if (existing?.status === "approved" && !["approved", "revoked"].includes(body.decision)) {
      return fail(409, "revoke_access_first");
    }
    if (body.decision === "revoked" && existing?.status !== "approved") return fail(409, "reviewer_not_active");
    let credential;
    let person = existing?.reviewerId && state.reviewers[existing.reviewerId];
    if (body.decision === "approved") {
      const displayName = clean(body.displayName, 60);
      if (body.identityVerified !== true || !displayName || /[@<>\r\n]/.test(displayName)) {
        return fail(400, "confirm_identity_and_public_display_name");
      }
      credential = `qgr_${randomBytes(32).toString("base64url")}`;
      person = { id: person?.id || randomUUID(), displayName, tokenHash: digest(credential), active: true };
      state.reviewers[person.id] = person;
    } else if (person && body.decision === "revoked") {
      person.active = false;
    }
    const updatedAt = now();
    state.applicants[email] = { status: body.decision, reviewerId: person?.id, updatedAt };
    state.decisions.push({ requestId: application.id, decision: body.decision, at: updatedAt, actor: "owner" });
    save(state);
    return result(200, { status: body.decision, credential });
  }

  function record(state, person, body) {
    if (!["signed-off", "changes-requested", "withdrawn"].includes(body.decision)) return fail(400, "invalid_decision");
    const published = version(body);
    if (!published) return fail(409, "unknown_curriculum_version");
    const scope = body.scope;
    const question = clean(body.question, 100);
    const level = body.level ?? null;
    if (!SCOPES.has(scope) ||
        (level != null && (!Number.isSafeInteger(level) || level < 0 ||
          !published.asks.some((item) => item.level === level))) ||
        (question && !published.asks.some((item) =>
          (item.question_id === question || item.config_id === question) && (level == null || item.level <= level)))) {
      return fail(400, "invalid_review_scope");
    }
    const prior = body.supersedes && state.reviews.find((r) => r.id === body.supersedes
      && r.reviewerId === person.id && r.pack === body.pack && r.version === body.version
      && r.sha256 === body.sha256 && r.question === (question || null) && r.scope === scope && r.level === level);
    if ((body.supersedes && !prior) || (body.decision === "withdrawn" && !prior)) {
      return fail(400, "invalid_prior_review");
    }
    if (prior && state.reviews.some((r) => r.supersedes === prior.id)) return fail(409, "review_already_superseded");
    const review = { id: randomUUID(), reviewerId: person.id, reviewer: person.displayName, reviewKind: "human",
      pack: body.pack, version: body.version, sha256: body.sha256, question: question || null,
      scope, level, decision: body.decision, supersedes: prior?.id || null, reviewedAt: now() };
    state.reviews.push(review);
    save(state);
    return result(201, { review });
  }

  return function handle(method, url, authorization, body = {}) {
    const route = url.pathname.slice("/v1/review/".length);
    if (method === "GET" && route === "status") return result(200, { applicationEmail: enabled && mailReady ? ALIAS : null });
    if (method === "GET" && route === "history") return history(url);
    if (method === "GET" && route === "versions") return versions(url.searchParams.get("pack"));
    if (!enabled) return fail(503, "review_service_unavailable");
    const token = /^Bearer ([!-~]{1,256})$/i.exec(authorization || "")?.[1] || "";
    if (!token) return fail(401, "authentication_required");
    const owner = constantMatch(digest(token), digest(ownerToken));
    if (route === "requests" || route === "requests/decision") {
      if (!owner) return fail(403, "owner_required");
      const state = read();
      if (method === "GET" && route === "requests") return result(200, { requests: queue(state) });
      if (method === "POST" && route === "requests/decision") return decide(state, body);
    }
    const state = read();
    const reviewer = reviewerFor(state, token);
    if (method === "GET" && route === "session" && (owner || reviewer)) {
      return result(200, { role: owner ? "owner" : "reviewer", displayName: reviewer?.displayName });
    }
    if (route === "entries" && method === "POST") {
      return reviewer ? record(state, reviewer, body) : fail(403, "reviewer_required");
    }
    return fail(404, "not_found");
  };
}
