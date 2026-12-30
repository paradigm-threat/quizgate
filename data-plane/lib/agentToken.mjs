/**
 * Device-scoped parent-agent tokens. Distinct from the full Parent Admin session.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isUuid } from "./userStore.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function authRoot() {
  return process.env.QUIZGATE_AUTH_DIR || join(__dirname, "../.data/auth");
}

function tokenDir() {
  const d = join(authRoot(), "agent-tokens");
  mkdirSync(d, { recursive: true });
  return d;
}

function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

function safeEqualHex(a, b) {
  try {
    const ab = Buffer.from(String(a), "hex");
    const bb = Buffer.from(String(b), "hex");
    return ab.length === bb.length && timingSafeEqual(ab, bb);
  } catch {
    return false;
  }
}

export function issueAgentToken(uuid) {
  if (!isUuid(uuid)) throw new Error("invalid_uuid");
  revokeAgentTokens(uuid);
  const token = `qgagt_${randomBytes(24).toString("hex")}`;
  const rec = {
    hash: hashToken(token),
    uuid: String(uuid).toLowerCase(),
    created_at_ms: Date.now(),
    prefix: token.slice(0, 12),
  };
  writeFileSync(join(tokenDir(), `${rec.hash}.json`), `${JSON.stringify(rec, null, 2)}\n`);
  return { token, prefix: rec.prefix, created_at_ms: rec.created_at_ms };
}

export function agentTokenStatus(uuid) {
  if (!isUuid(uuid)) return { active: false };
  const want = String(uuid).toLowerCase();
  for (const name of readdirSync(tokenDir())) {
    if (!name.endsWith(".json")) continue;
    try {
      const rec = JSON.parse(readFileSync(join(tokenDir(), name), "utf8"));
      if (rec.uuid === want) {
        return {
          active: true,
          prefix: rec.prefix,
          created_at_ms: rec.created_at_ms,
        };
      }
    } catch {
      /* skip */
    }
  }
  return { active: false };
}

export function revokeAgentTokens(uuid) {
  if (!isUuid(uuid)) return 0;
  const want = String(uuid).toLowerCase();
  let n = 0;
  for (const name of readdirSync(tokenDir())) {
    if (!name.endsWith(".json")) continue;
    const fp = join(tokenDir(), name);
    try {
      const rec = JSON.parse(readFileSync(fp, "utf8"));
      if (rec.uuid === want) {
        unlinkSync(fp);
        n += 1;
      }
    } catch {
      /* skip */
    }
  }
  return n;
}

export function sessionFromAgentToken(header) {
  if (!header || !String(header).startsWith("Bearer ")) return null;
  const token = String(header).slice(7).trim();
  if (!token.startsWith("qgagt_")) return null;
  const hash = hashToken(token);
  const fp = join(tokenDir(), `${hash}.json`);
  if (!existsSync(fp)) return null;
  try {
    const rec = JSON.parse(readFileSync(fp, "utf8"));
    if (!safeEqualHex(rec.hash, hash) || !isUuid(rec.uuid)) return null;
    return { uuid: rec.uuid, kind: "agent_token", prefix: rec.prefix };
  } catch {
    return null;
  }
}
