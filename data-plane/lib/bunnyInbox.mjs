/**
 * Bunny uncurated inbox for QuizGate day-batches (MyProblem gather pattern).
 * Path: inbox/batch/{uuid}/{day}/day.json
 * Optional content-addressed blob/{sha}.json
 *
 * Env: BUNNY_STORAGE_API_KEY, BUNNY_STORAGE_ZONE, BUNNY_STORAGE_HOST, BUNNY_CDN_BASE
 * Optional: QUIZGATE_BUNNY_PATH_PREFIX (prepended under zone, e.g. quizgate/)
 */
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MAX_BYTES = 2 * 1024 * 1024; // day-batch JSON is lean

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function bunnyConfigured() {
  return Boolean(process.env.BUNNY_STORAGE_API_KEY?.trim());
}

export function loadMediaUploadConfig() {
  const candidates = [
    process.env.QUIZGATE_MEDIA_UPLOAD_PATH,
    join(__dirname, "../quizgate-users/media-upload.v1.json"),
  ].filter(Boolean);
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      return JSON.parse(readFileSync(p, "utf8"));
    } catch {
      /* */
    }
  }
  return null;
}

export function bunnyConfig() {
  const file = loadMediaUploadConfig();
  const key = process.env.BUNNY_STORAGE_API_KEY?.trim() || "";
  const zone =
    process.env.BUNNY_STORAGE_ZONE?.trim() ||
    file?.storage_zone ||
    "myproblem-stills";
  const host =
    process.env.BUNNY_STORAGE_HOST?.trim() ||
    file?.storage_host ||
    "storage.bunnycdn.com";
  const cdn = (
    process.env.BUNNY_CDN_BASE?.trim() ||
    file?.cdn_host ||
    "https://myproblem-stills.b-cdn.net"
  ).replace(/\/$/, "");
  const prefix = (
    process.env.QUIZGATE_BUNNY_PATH_PREFIX?.trim() ||
    file?.path_prefix ||
    "quizgate"
  )
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-");
  return { key, zone, host, cdn, prefix };
}

function withPrefix(relPath, prefix) {
  const rel = String(relPath || "").replace(/^\/+/, "");
  if (!prefix) return rel;
  return `${prefix}/${rel}`;
}

async function putBytes(data, bunnyPath, contentType) {
  const cfg = bunnyConfig();
  if (!cfg.key) return { ok: false, error: "bunny_not_configured" };
  const putRes = await fetch(`https://${cfg.host}/${cfg.zone}/${bunnyPath}`, {
    method: "PUT",
    headers: {
      AccessKey: cfg.key,
      "Content-Type": contentType || "application/octet-stream",
    },
    body: new Uint8Array(data),
  });
  if (!putRes.ok && putRes.status !== 201) {
    const detail = await putRes.text().catch(() => "");
    return {
      ok: false,
      error: `bunny_upload_${putRes.status}`,
      detail: String(detail || "").slice(0, 200),
    };
  }
  return {
    ok: true,
    url: `${cfg.cdn}/${bunnyPath}`,
    path: bunnyPath,
  };
}

async function getBytes(bunnyPath) {
  const cfg = bunnyConfig();
  if (!cfg.key) return { ok: false, error: "bunny_not_configured" };
  const res = await fetch(`https://${cfg.host}/${cfg.zone}/${bunnyPath}`, {
    method: "GET",
    headers: { AccessKey: cfg.key },
  });
  if (res.status === 404) return { ok: false, error: "not_found" };
  if (!res.ok) return { ok: false, error: `bunny_get_${res.status}` };
  const buf = Buffer.from(await res.arrayBuffer());
  return { ok: true, data: buf, path: bunnyPath };
}

/** Canonical inbox object path for a uuid+day day-batch. */
export function dayBatchInboxPath(uuid, day) {
  if (!UUID_RE.test(uuid)) throw new Error("invalid_uuid");
  if (!DAY_RE.test(day)) throw new Error("invalid_day");
  const cfg = bunnyConfig();
  return withPrefix(`inbox/batch/${uuid.toLowerCase()}/${day}/day.json`, cfg.prefix);
}

/**
 * PUT day-batch JSON to Bunny inbox (last-write-wins replace for same uuid+day).
 * @param {{ uuid: string, day: string, body: string|object, alsoBlob?: boolean }} opts
 */
export async function putDayBatchInbox(opts) {
  const uuid = String(opts.uuid || "");
  const day = String(opts.day || "");
  if (!UUID_RE.test(uuid)) return { ok: false, error: "invalid_uuid" };
  if (!DAY_RE.test(day)) return { ok: false, error: "invalid_day" };
  const text =
    typeof opts.body === "string"
      ? opts.body
      : JSON.stringify(opts.body, null, 2) + "\n";
  const data = Buffer.from(text, "utf8");
  if (data.byteLength > MAX_BYTES) {
    return { ok: false, error: "file_too_large", max_bytes: MAX_BYTES };
  }
  const sha = sha256Hex(data);
  const cfg = bunnyConfig();
  const urls = [];
  const paths = [];

  if (opts.alsoBlob !== false) {
    const blobPath = withPrefix(`blob/${sha}.json`, cfg.prefix);
    const blob = await putBytes(data, blobPath, "application/json");
    if (blob.ok) {
      urls.push(blob.url);
      paths.push(blob.path);
    }
  }

  const objPath = dayBatchInboxPath(uuid, day);
  const put = await putBytes(data, objPath, "application/json");
  if (!put.ok) return put;
  urls.unshift(put.url);
  paths.unshift(put.path);

  return {
    ok: true,
    object_id: day,
    source_user: uuid.toLowerCase(),
    kind: "batch",
    urls,
    url: urls[0] || "",
    paths,
    path: paths[0] || "",
    sha256: sha,
    mime: "application/json",
    replaced: true,
  };
}

/** Best-effort GET of prior day-batch JSON from Bunny (for LWW merge). */
export async function getDayBatchInbox(uuid, day) {
  try {
    const path = dayBatchInboxPath(uuid, day);
    const got = await getBytes(path);
    if (!got.ok) return null;
    return JSON.parse(got.data.toString("utf8"));
  } catch {
    return null;
  }
}
