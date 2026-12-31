/**
 * quizgate-users tip store — text-only commits as quizgate-batch.
 * Intake must NOT call commitProfile / appendEvents; batch is sole writer.
 */
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  appendFileSync,
  readdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { gatewayConfigured, callToolSync } from "./tipGateway.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = join(__dirname, "../quizgate-users");

export const SERVICE_ID = "quizgate-batch";
export const SERVICE_EMAIL = "quizgate-batch@quizgate.app";
export const BRANCH = "users";

const BINARY_RE =
  /\.(bin|wav|mp3|m4a|aac|jpg|jpeg|png|gif|webp|mp4|mov|pdf|zip)$/i;

export function usersRoot() {
  return process.env.QUIZGATE_USERS_ROOT || DEFAULT_ROOT;
}

function ensureRepo() {
  const root = usersRoot();
  if (!existsSync(join(root, ".git"))) {
    mkdirSync(join(root, "users"), { recursive: true });
    execFileSync("git", ["init", "-b", "main"], { cwd: root });
    writeFileSync(join(root, "users", ".gitkeep"), "");
    execFileSync("git", ["add", "-A"], { cwd: root });
    gitCommit(root, "chore: init quizgate-users");
    try {
      execFileSync("git", ["branch", BRANCH], { cwd: root });
    } catch {
      /* exists */
    }
  }
  return root;
}

function git(root, args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function gitCommit(root, message) {
  execFileSync(
    "git",
    [
      "-c",
      `user.name=${SERVICE_ID}`,
      "-c",
      `user.email=${SERVICE_EMAIL}`,
      "commit",
      "-m",
      message,
    ],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
}

function checkoutUsers(root) {
  const branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
  if (branch !== BRANCH) {
    try {
      git(root, ["checkout", BRANCH]);
    } catch {
      git(root, ["checkout", "-b", BRANCH]);
    }
  }
}

function userDir(uuid) {
  return join(ensureRepo(), "users", uuid);
}

export function isUuid(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(id || ""),
  );
}

export function emptyProfile(uuid) {
  const now = Date.now();
  return {
    schema: "quizgate.user.profile.v1",
    user_uuid: uuid,
    updated_at_ms: now,
    curriculum_id: "basic-math",
    // Level-up readiness lives in users/<uuid>/analysis.json (gateway analyzer), not here.
    settings: {
      interval_ms: 2_400_000, // 40m
      jitter_ms: 600_000, // ±10m → 30–50m window
      performance_preference: "auto",
      time_earn_cap_minutes: 120,
    },
    content_hints: [],
    remote_ai: false,
    admin: {
      ai_enabled: false,
      human_enabled: false,
      email_hash: null,
    },
  };
}

let lastTipRefreshAt = 0;

/**
 * Keep the local checkout a read replica of the gateway-written tip. Set
 * QUIZGATE_TIP_REMOTE (e.g. git://127.0.0.1:9418/quizgate-users.git). No-op when unset,
 * throttled (QUIZGATE_TIP_REFRESH_MS, default 30s), and fail-soft.
 */
export function refreshFromTip(force = false) {
  const remote = String(process.env.QUIZGATE_TIP_REMOTE || "").trim();
  if (!remote) return false;
  const gap = Number(process.env.QUIZGATE_TIP_REFRESH_MS || 30_000);
  const now = Date.now();
  if (!force && now - lastTipRefreshAt < gap) return false;
  lastTipRefreshAt = now;
  try {
    const root = ensureRepo();
    git(root, ["fetch", remote, BRANCH]);
    git(root, ["checkout", "-B", BRANCH, "FETCH_HEAD", "--force"]);
    return true;
  } catch {
    return false;
  }
}

export function loadProfile(uuid) {
  if (!isUuid(uuid)) return null;
  refreshFromTip();
  const p = join(userDir(uuid), "profile.json");
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8"));
}

/** Read-only path (never creates/initializes the checkout). */
function peekUserDir(uuid) {
  return join(usersRoot(), "users", uuid);
}

const DAY_FILE_RE = /^(\d{4}-\d{2}-\d{2})\.json$/;

/** Day files the gateway wrote under users/<uuid>/days/ (oldest first, last `limit`). */
export function readUserDays(uuid, limit = 90, { strict = false } = {}) {
  if (!isUuid(uuid)) return [];
  if (strict && process.env.QUIZGATE_TIP_REMOTE?.trim()) {
    if (!refreshFromTip(true)) throw new Error("quizgate_history_unavailable");
  } else {
    refreshFromTip();
  }
  const dir = join(peekUserDir(uuid), "days");
  if (!existsSync(dir)) return [];
  const days = readdirSync(dir)
    .map((f) => DAY_FILE_RE.exec(f)?.[1])
    .filter(Boolean)
    .sort();
  const out = [];
  for (const day of days.slice(limit > 0 ? -limit : 0)) {
    try {
      out.push(JSON.parse(readFileSync(join(dir, `${day}.json`), "utf8")));
    } catch {
      if (strict) throw new Error("quizgate_history_unavailable");
    }
  }
  return out;
}

export function readUserDay(uuid, day) {
  if (!isUuid(uuid) || !/^\d{4}-\d{2}-\d{2}$/.test(String(day || ""))) return null;
  refreshFromTip();
  const p = join(peekUserDir(uuid), "days", `${day}.json`);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

/** Latest analysis.json (level-up proposal) written by the gateway analyzer. */
export function readAnalysis(uuid) {
  if (!isUuid(uuid)) return null;
  refreshFromTip();
  const p = join(peekUserDir(uuid), "analysis.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

/** @deprecated Tip no longer stores event trails — Bunny day-batches are SoT. */
export function readEventsTail(uuid, maxLines = 200) {
  const p = join(userDir(uuid), "events.jsonl");
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, "utf8").split("\n").filter(Boolean);
  return lines.slice(-maxLines);
}

/** @deprecated Tip no longer stores day rollups — Bunny day-batches are SoT. */
export function readDays(uuid) {
  const p = join(userDir(uuid), "days.jsonl");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter(Boolean);
}

/**
 * Sole tip writer entry — author must be quizgate-batch.
 */
export function commitUserFiles(uuid, writes, message, author = SERVICE_ID) {
  if (author !== SERVICE_ID) {
    throw new PermissionError("only quizgate-batch may commit tip files");
  }
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  if (gatewayConfigured()) return commitViaGateway(uuid, writes);
  const root = ensureRepo();
  checkoutUsers(root);
  const dir = userDir(uuid);
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(writes)) {
    if (BINARY_RE.test(rel) || (typeof content === "string" && content.includes("\0"))) {
      throw new Error("binaries_rejected");
    }
    const dest = join(dir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
  git(root, ["add", "-A", `users/${uuid}`]);
  const status = git(root, ["status", "--porcelain"]).trim();
  if (!status) return false;
  gitCommit(root, message || `batch: update ${uuid}`);
  const an = git(root, ["log", "-1", "--format=%an"]).trim();
  if (an !== SERVICE_ID) {
    throw new Error("commit_author_mismatch");
  }
  return true;
}

/**
 * Gateway mode: the Relay gateway is the only committer. Standing settings go through
 * admin_put_profile; the local checkout only mirrors the result (never committed here).
 */
function commitViaGateway(uuid, writes) {
  const paths = Object.keys(writes);
  if (paths.some((rel) => rel !== "profile.json")) {
    throw new Error("gateway_supports_profile_json_only");
  }
  const text = writes["profile.json"];
  let profile;
  try {
    profile = JSON.parse(String(text));
  } catch {
    throw new Error("invalid_profile_json");
  }
  callToolSync("admin_put_profile", { profile }, { user: uuid });
  const dir = userDir(uuid);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "profile.json"), text);
  return true;
}

export function publishRemotes(remotes) {
  // Gateway mode: nothing to push; the gateway already committed.
  if (gatewayConfigured()) return;
  const root = ensureRepo();
  checkoutUsers(root);
  const list =
    remotes ||
    String(process.env.QUIZGATE_PUBLISH_REMOTES || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  for (const remote of list) {
    execFileSync("git", ["push", remote, BRANCH], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
}

export function appendLocalJsonl(uuid, fileName, lineObj) {
  /** Queue-side helper for tests — does not commit. */
  const dir = userDir(uuid);
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, fileName), JSON.stringify(lineObj) + "\n");
}

export function listLocalUuidsOpsOnly() {
  const root = join(ensureRepo(), "users");
  if (!existsSync(root)) return [];
  return readdirSync(root).filter(isUuid);
}

class PermissionError extends Error {
  constructor(msg) {
    super(msg);
    this.name = "PermissionError";
  }
}

export { PermissionError, randomUUID };
