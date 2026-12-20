/** Pure Parent Admin chat helpers. No DOM, no secrets. */

export const CHAT_HISTORY_CAP = 60;
export const CHAT_NS_KEY = "quizgate_admin_chat_ns";
export const CHAT_ACCOUNT_KEY = "quizgate_admin_chat_account";

export function jobsLabel(count) {
  const n = Number(count) || 0;
  return n === 1 ? "1 job" : n + " jobs";
}

export function needsYouLabel({ pendingStatus, pendingTotal, proposalPresent }) {
  const proposal = proposalPresent === true;
  if (pendingStatus !== "ok") {
    return proposal ? "1 proposal · pending unknown" : "Pending unknown";
  }
  const total = Number(pendingTotal) || 0;
  if (proposal && total > 0) return "1 proposal · " + jobsLabel(total);
  if (proposal) return "1 proposal";
  if (total > 0) return jobsLabel(total) + " pending";
  return "Nothing waiting";
}

export function pendingEventLine(pendingStatus, pendingTotal) {
  if (pendingStatus !== "ok") return "Checked pending jobs — unknown";
  const total = Number(pendingTotal) || 0;
  if (total <= 0) return "Checked pending jobs — none";
  return "Checked pending jobs — " + jobsLabel(total);
}

export function pendingAnswer({ pendingStatus, pendingTotal, proposalPresent }) {
  if (pendingStatus !== "ok") {
    return (
      "Pending is unknown. Refresh to check again." +
      (proposalPresent ? " A proposal is awaiting your review in Decisions." : "")
    );
  }
  const total = Number(pendingTotal) || 0;
  let text =
    total > 0
      ? jobsLabel(total) +
        (total === 1 ? " is pending. " : " are pending. ") +
        "Review pending jobs to confirm a batch."
      : "No curation jobs are pending.";
  if (proposalPresent) text += " A proposal is awaiting your review in Decisions.";
  return text;
}

export function reviewStopLine({ pendingStatus, pendingTotal, proposalPresent }) {
  if (pendingStatus !== "ok") return "Pending is unknown. Refresh to check again.";
  const total = Number(pendingTotal) || 0;
  if (total > 0) return null;
  if (proposalPresent) return "No curation jobs pending. A proposal is still awaiting review.";
  return "Nothing waiting.";
}

export function batchResultLine({ processed, closedWithoutTip, proposalsReturned, pendingAfter }) {
  const bits = [
    "Processed " + (processed ?? 0) + " jobs",
    (closedWithoutTip ?? 0) + " closed without a tip",
  ];
  if (proposalsReturned) bits.push(proposalsReturned + " proposal returned for review");
  bits.push((pendingAfter ?? 0) + " pending after refresh");
  return bits.join("; ");
}

export function classifyIntent(text) {
  const q = String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[?!.,]+$/g, "")
    .replace(/\s+/g, " ");
  if (!q) return "empty";
  if (/^(how did today go|today'?s progress|how was today)$/.test(q)) return "progress";
  if (/^(what is pending|what'?s pending|pending jobs)$/.test(q)) return "pending";
  if (/^(what changed recently|what changed|recent changes)$/.test(q)) return "recent";
  if (
    q === "advanced" ||
    (/\badvanced\b/.test(q) && /\bcurat/.test(q)) ||
    /^(run |do |start )?advanced( curation| analysis| review)?$/.test(q)
  ) {
    return "advanced";
  }
  if (
    /^(review pending jobs|do today'?s review|review jobs)$/.test(q) ||
    /^(run |do |start )?(basic )?curat(e|ion)$/.test(q) ||
    /^(please )?(run|do|start) (the )?(basic )?curation$/.test(q) ||
    q === "curate" ||
    q === "basic curation" ||
    q === "basic analysis"
  ) {
    return "curate";
  }
  return "other";
}

export function advancedUnavailableLine() {
  return "Onboard AI is not available in this browser. Only basic analysis can run here.";
}

export function drainConfirmNeeded(pendingStatus, pendingTotal) {
  return pendingStatus === "ok" && (Number(pendingTotal) || 0) > 0;
}

const SECRETISH =
  /(bearer\s+[a-z0-9._\-]+)|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})|([a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,})|(\b\d{6}\b)/gi;

export function redactText(text) {
  return String(text || "").replace(SECRETISH, "[redacted]");
}

export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
}

export function capHistory(lines, cap = CHAT_HISTORY_CAP) {
  const list = Array.isArray(lines) ? lines : [];
  if (list.length <= cap) return { lines: list, truncated: false };
  return { lines: list.slice(-cap), truncated: true };
}

export async function accountTag(uuid) {
  const raw = String(uuid || "");
  if (!raw || !globalThis.crypto?.subtle) return "anon";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function chatStorageKey(ns) {
  return "quizgate_admin_chat_v1_" + String(ns || "anon");
}

export function countDoneEmpty(results) {
  if (!Array.isArray(results)) return 0;
  return results.filter(
    (r) => r?.status === "done_empty" || r?.outcome === "done_empty" || r?.done_empty,
  ).length;
}

export function helperAvailabilityName(value) {
  const v = String(value || "").toLowerCase();
  if (v === "available" || v === "readily") return "available";
  if (v === "downloadable" || v === "after-download") return "downloadable";
  if (v === "downloading") return "downloading";
  return "unavailable";
}
