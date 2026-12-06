/**
 * Tip git history for users/{uuid}/profile.json — admin visibility.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { isUuid, usersRoot, BRANCH } from "./userStore.mjs";
import { diffProfileSummary } from "./profileDiff.mjs";

const RECORD_SEP = "\x1e";
const FIELD_SEP = "\x1f";

function git(root, args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function profilePath(uuid) {
  return `users/${uuid}/profile.json`;
}

function parseBodyChanges(body) {
  const lines = String(body || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "));
  return lines.map((l) => l.slice(2).trim()).filter(Boolean);
}

function showProfileAt(root, rev, relPath) {
  try {
    const raw = git(root, ["show", `${rev}:${relPath}`]);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * @param {string} uuid
 * @param {number} [limit=40]
 * @returns {{ user_uuid: string, commits: object[] }}
 */
export function listProfileHistory(uuid, limit = 40) {
  if (!isUuid(uuid)) return { user_uuid: uuid, commits: [] };
  const root = usersRoot();
  const rel = profilePath(uuid);
  if (!existsSync(join(root, ".git")) || !existsSync(join(root, rel))) {
    return { user_uuid: uuid, commits: [] };
  }
  const lim = Math.min(Math.max(1, Number(limit) || 40), 100);
  let raw;
  try {
    // Ensure we read from users branch when present
    try {
      git(root, ["rev-parse", "--verify", BRANCH]);
    } catch {
      /* use HEAD */
    }
    raw = git(root, [
      "log",
      BRANCH,
      `-n${lim}`,
      `--format=${RECORD_SEP}%H${FIELD_SEP}%an${FIELD_SEP}%at${FIELD_SEP}%s${FIELD_SEP}%b`,
      "--",
      rel,
    ]);
  } catch {
    try {
      raw = git(root, [
        "log",
        `-n${lim}`,
        `--format=${RECORD_SEP}%H${FIELD_SEP}%an${FIELD_SEP}%at${FIELD_SEP}%s${FIELD_SEP}%b`,
        "--",
        rel,
      ]);
    } catch {
      return { user_uuid: uuid, commits: [] };
    }
  }

  const commits = [];
  const parts = raw.split(RECORD_SEP).filter(Boolean);
  for (const part of parts) {
    const [sha, author, atSec, subject, ...bodyParts] = part.split(FIELD_SEP);
    if (!sha) continue;
    const body = bodyParts.join(FIELD_SEP).replace(/\n+$/, "");
    let changes = parseBodyChanges(body);
    if (!changes.length) {
      const after = showProfileAt(root, sha, rel);
      let before = null;
      try {
        const parent = git(root, ["rev-parse", `${sha}^`]).trim();
        before = showProfileAt(root, parent, rel);
      } catch {
        before = null;
      }
      changes = diffProfileSummary(before, after);
    }
    commits.push({
      sha: sha.trim(),
      author: (author || "").trim(),
      committed_at_ms: (Number(atSec) || 0) * 1000,
      subject: (subject || "").trim(),
      body: body.trim(),
      changes,
    });
  }
  return { user_uuid: uuid, commits };
}
