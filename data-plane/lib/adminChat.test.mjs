import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  needsYouLabel,
  pendingAnswer,
  pendingEventLine,
  reviewStopLine,
  classifyIntent,
  redactText,
  batchResultLine,
  capHistory,
  chatStorageKey,
  advancedUnavailableLine,
  drainConfirmNeeded,
} from "../../site/admin/chatLogic.js";

describe("Parent Admin chat labels", () => {
  it("uses combined Needs you labels and never treats unknown as zero", () => {
    assert.equal(
      needsYouLabel({ pendingStatus: "ok", pendingTotal: 0, proposalPresent: false }),
      "Nothing waiting",
    );
    assert.equal(
      needsYouLabel({ pendingStatus: "ok", pendingTotal: 1, proposalPresent: false }),
      "1 job pending",
    );
    assert.equal(
      needsYouLabel({ pendingStatus: "ok", pendingTotal: 8, proposalPresent: false }),
      "8 jobs pending",
    );
    assert.equal(
      needsYouLabel({ pendingStatus: "ok", pendingTotal: 0, proposalPresent: true }),
      "1 proposal",
    );
    assert.equal(
      needsYouLabel({ pendingStatus: "ok", pendingTotal: 3, proposalPresent: true }),
      "1 proposal · 3 jobs",
    );
    assert.equal(
      needsYouLabel({ pendingStatus: "unknown", pendingTotal: null, proposalPresent: false }),
      "Pending unknown",
    );
    assert.equal(
      needsYouLabel({ pendingStatus: "unknown", pendingTotal: 0, proposalPresent: true }),
      "1 proposal · pending unknown",
    );
  });

  it("keeps review and pending copy aligned with the shared snapshot", () => {
    assert.equal(pendingEventLine("ok", 0), "Checked pending jobs — none");
    assert.equal(pendingEventLine("ok", 8), "Checked pending jobs — 8 jobs");
    assert.equal(pendingEventLine("unknown", null), "Checked pending jobs — unknown");
    assert.equal(
      reviewStopLine({ pendingStatus: "ok", pendingTotal: 0, proposalPresent: true }),
      "No curation jobs pending. A proposal is still awaiting review.",
    );
    assert.equal(
      reviewStopLine({ pendingStatus: "unknown", pendingTotal: null, proposalPresent: false }),
      "Pending is unknown. Refresh to check again.",
    );
    assert.match(
      pendingAnswer({ pendingStatus: "ok", pendingTotal: 8, proposalPresent: true }),
      /8 jobs are pending/,
    );
  });

  it("classifies suggested prompts and redacts secrets from stored text", () => {
    assert.equal(classifyIntent("What is pending?"), "pending");
    assert.equal(classifyIntent("Review pending jobs"), "curate");
    assert.equal(classifyIntent("How did today go?"), "progress");
    assert.equal(classifyIntent("run curation"), "curate");
    assert.equal(classifyIntent("Please run basic curation"), "curate");
    assert.equal(classifyIntent("do curation"), "curate");
    assert.equal(classifyIntent("basic curation"), "curate");
    assert.equal(classifyIntent("curate"), "curate");
    assert.equal(classifyIntent("advanced"), "advanced");
    assert.equal(classifyIntent("Run advanced curation"), "advanced");
    assert.equal(classifyIntent("Do today’s review"), "curate");
    assert.match(advancedUnavailableLine(), /Only basic analysis/);
    assert.equal(drainConfirmNeeded("ok", 3), true);
    assert.equal(drainConfirmNeeded("ok", 0), false);
    assert.equal(drainConfirmNeeded("unknown", 3), false);
    const redacted = redactText(
      "token Bearer abc.def UUID 2fa33c7a-0c45-436c-8a2a-bf5d48328c12 mail parent@example.com code 123456",
    );
    assert.equal(redacted.includes("Bearer abc.def"), false);
    assert.equal(redacted.includes("2fa33c7a-0c45-436c-8a2a-bf5d48328c12"), false);
    assert.equal(redacted.includes("parent@example.com"), false);
    assert.equal(redacted.includes("123456"), false);
  });

  it("caps local history and keeps storage keys opaque", () => {
    const capped = capHistory(
      Array.from({ length: 65 }, (_, i) => ({ kind: "event", text: "line " + i })),
    );
    assert.equal(capped.truncated, true);
    assert.equal(capped.lines.length, 60);
    assert.equal(chatStorageKey("opaque-ns").includes("uuid"), false);
    assert.equal(
      batchResultLine({ processed: 3, closedWithoutTip: 3, proposalsReturned: 1, pendingAfter: 0 }),
      "Processed 3 jobs; 3 closed without a tip; 1 proposal returned for review; 0 pending after refresh",
    );
  });
});
