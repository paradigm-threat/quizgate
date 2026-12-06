/**
 * Aggregate private day-batch by_question / by_format maps into public
 * per-pack stats (no UUID keys). Used by batch SI / site curricula browser.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { batchesRoot, assertDayKey } from "./dayBatch.mjs";

const COUNT_KEYS = ["shown", "correct", "wrong", "skipped"];

function emptyCounts() {
  return { shown: 0, correct: 0, wrong: 0, skipped: 0 };
}

function addCounts(dst, src) {
  if (!src || typeof src !== "object") return;
  for (const k of COUNT_KEYS) {
    const n = Number(src[k]);
    if (Number.isFinite(n) && n > 0) dst[k] += Math.floor(n);
  }
}

function mergeMap(dst, src) {
  if (!src || typeof src !== "object") return;
  for (const [key, block] of Object.entries(src)) {
    if (!key || key.length > 128 || /[\\/\0]/.test(key)) continue;
    if (!dst[key]) dst[key] = emptyCounts();
    addCounts(dst[key], block);
  }
}

function listDayDirs(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name))
    .map((d) => d.name)
    .sort();
}

/**
 * Sum by_question / by_format across UUID day-batch files for recent closed days.
 * @param {{ days?: number, root?: string, packIds?: string[] }} opts
 * @returns {Record<string, object>} pack_id → public stats blob
 */
export function aggregatePublicStats(opts = {}) {
  const root = opts.root || batchesRoot();
  const maxDays = Math.max(1, Math.min(Number(opts.days) || 30, 365));
  const dayDirs = listDayDirs(root).slice(-maxDays);
  /** @type {Map<string, { by_question: object, by_format: object, by_config: object, days: Set<string>, files: number }>} */
  const packs = new Map();

  const allow = opts.packIds
    ? new Set(opts.packIds.map((s) => String(s)))
    : null;

  for (const day of dayDirs) {
    let dayKey;
    try {
      dayKey = assertDayKey(day);
    } catch {
      continue;
    }
    const dayPath = join(root, dayKey);
    const files = readdirSync(dayPath).filter((f) => f.endsWith(".json"));
    for (const fn of files) {
      let rec;
      try {
        rec = JSON.parse(readFileSync(join(dayPath, fn), "utf8"));
      } catch {
        continue;
      }
      const packId = String(rec?.curriculum_id || "").trim();
      if (!packId || (allow && !allow.has(packId))) continue;
      if (!packs.has(packId)) {
        packs.set(packId, {
          by_question: {},
          by_format: {},
          by_config: {},
          days: new Set(),
          files: 0,
        });
      }
      const bucket = packs.get(packId);
      bucket.days.add(dayKey);
      bucket.files += 1;
      mergeMap(bucket.by_question, rec.by_question);
      mergeMap(bucket.by_format, rec.by_format);
      // by_config reserved; day batches do not yet emit config_id keys.
      mergeMap(bucket.by_config, rec.by_config);
    }
  }

  const updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  /** @type {Record<string, object>} */
  const out = {};
  for (const [packId, b] of packs) {
    out[packId] = {
      schema: "quizgate.public_curriculum_stats.v1",
      pack_id: packId,
      updated_at: updatedAt,
      days_included: [...b.days].sort(),
      batch_files: b.files,
      by_question: b.by_question,
      by_format: b.by_format,
      by_config: b.by_config,
    };
  }
  return out;
}

/**
 * Write one JSON file per pack under outDir (e.g. site/curricula/stats).
 * Never writes UUID keys.
 */
export function writePublicStats(outDir, statsByPack) {
  mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const [packId, blob] of Object.entries(statsByPack || {})) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(packId)) continue;
    const target = join(outDir, `${packId}.json`);
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, JSON.stringify(blob, null, 2) + "\n");
    renameSync(tmp, target);
    written.push(target);
  }
  return written;
}
