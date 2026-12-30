/**
 * Read-only catalog lookup for parent MCP `my_recent_questions`.
 * Prefers published asks.json (rendered prompt/choices); falls back to pack curriculum.json.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const PACK_PREFIX = [
  ["fa.", "first-access"],
  ["bm.", "basic-math"],
  ["ft.", "first-touch"],
  ["er.", "early-ready"],
];

function asksDirs() {
  const out = [];
  if (process.env.QUIZGATE_ASKS_DIR) out.push(process.env.QUIZGATE_ASKS_DIR);
  out.push(join(__dirname, "../../site/curricula/packs"));
  out.push("/opt/quizgate/site/curricula/packs");
  return out;
}

function curriculumDirs() {
  return [
    join(__dirname, "../../UnlockQuiz/assets/curricula"),
    "/opt/quizgate/UnlockQuiz/assets/curricula",
  ];
}

function latestAsksFile(dir, packId) {
  if (!existsSync(dir)) return null;
  let best = null;
  let bestVer = -1;
  const re = new RegExp(`^${packId}-v(\\d+)-asks\\.json$`);
  for (const name of readdirSync(dir)) {
    const m = re.exec(name);
    if (!m) continue;
    const v = Number(m[1]);
    if (v > bestVer) {
      bestVer = v;
      best = join(dir, name);
    }
  }
  return best;
}

let cached = null;

function loadIndex() {
  if (cached) return cached;
  const byQid = new Map();
  for (const dir of asksDirs()) {
    if (!existsSync(dir)) continue;
    for (const pack of ["first-access", "basic-math", "first-touch", "early-ready"]) {
      const fp = latestAsksFile(dir, pack);
      if (!fp) continue;
      try {
        const raw = JSON.parse(readFileSync(fp, "utf8"));
        for (const ask of raw.asks || []) {
          const qid = String(ask.question_id || "").trim();
          if (!qid) continue;
          const prev = byQid.get(qid);
          // Prefer a choice rendering as the canonical parent-facing text.
          if (prev && prev.format === "choice" && ask.format !== "choice") continue;
          byQid.set(qid, {
            qid,
            pack: raw.pack_id || pack,
            level: ask.level,
            format: ask.format,
            spoken: ask.spoken || "",
            display: ask.display_symbolic || "",
            choices: Array.isArray(ask.choices) ? ask.choices.slice(0, 8) : [],
            correct: ask.correct_choice || ask.shown_token || "",
            prompt_source: "asks",
          });
        }
      } catch {
        /* skip unreadable pack */
      }
    }
    if (byQid.size) break;
  }
  if (byQid.size === 0) {
    for (const root of curriculumDirs()) {
      if (!existsSync(root)) continue;
      for (const pack of ["first-access", "basic-math"]) {
        const fp = join(root, pack, "curriculum.json");
        if (!existsSync(fp)) continue;
        try {
          const raw = JSON.parse(readFileSync(fp, "utf8"));
          for (const item of raw.items || []) {
            const qid = String(item.id || "").trim();
            if (!qid || byQid.has(qid)) continue;
            byQid.set(qid, {
              qid,
              pack,
              level: item.level,
              format: Array.isArray(item.formats) ? item.formats[0] : "",
              spoken: item.spoken || "",
              display: item.symbolic || "",
              choices: Array.isArray(item.choices) ? item.choices.slice(0, 8) : [],
              correct: item.correct || "",
              prompt_source: "curriculum",
            });
          }
        } catch {
          /* skip */
        }
      }
    }
  }
  cached = byQid;
  return byQid;
}

export function packFromQid(qid) {
  const id = String(qid || "");
  for (const [prefix, pack] of PACK_PREFIX) {
    if (id.startsWith(prefix)) return pack;
  }
  // basic-math catalog / asks.json keep legacy ids (a01, s03, m12, d01).
  if (/^[asmd]\d+$/.test(id)) return "basic-math";
  return null;
}

export function lookupQuestion(qid) {
  const id = String(qid || "").trim();
  if (!id) return null;
  const hit = loadIndex().get(id);
  if (hit) return hit;
  // Accept canonical bm.k.a01 when the published asks row is legacy a01.
  const m = /^bm\.[^.]+\.(.+)$/.exec(id);
  if (m) return loadIndex().get(m[1]) || null;
  return null;
}

export function resetCatalogLookupCache() {
  cached = null;
}
