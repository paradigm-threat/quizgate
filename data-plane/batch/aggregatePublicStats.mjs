#!/usr/bin/env node
/**
 * Roll private Intake day batches → public site/curricula/stats/{pack}.json
 * (no UUIDs). Invoked by batch SI after drain, or standalone:
 *
 *   QUIZGATE_BATCH_DIR=/var/quizgate/cache/batches \
 *     node batch/aggregatePublicStats.mjs --out ../site/curricula/stats
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  aggregatePublicStats,
  writePublicStats,
} from "../lib/publicCurriculumStats.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

function parseArgs(argv) {
  const out = { days: 30, outDir: join(ROOT, "site/curricula/stats"), dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) out.outDir = resolve(argv[++i]);
    else if (a === "--days" && argv[i + 1]) out.days = Number(argv[++i]);
    else if (a === "--dry") out.dry = true;
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
const stats = aggregatePublicStats({ days: opts.days });
const packs = Object.keys(stats);
if (opts.dry) {
  console.log(JSON.stringify({ packs, sample: stats[packs[0]] || null }, null, 2));
  process.exit(0);
}
const written = writePublicStats(opts.outDir, stats);
console.log(
  `public curriculum stats: packs=${packs.length || 0} wrote=${written.length} → ${opts.outDir}`,
);
