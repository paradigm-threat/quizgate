import { familyStore } from "./familyStore.mjs";
import { sendTransferApprovalEmail } from "./mail.mjs";

export function createTransferAssistance({ store = familyStore, mail = sendTransferApprovalEmail } = {}) {
  return async (name, reference, principal, ip = "unknown") => {
    if (!["parent", "transfer_staff"].includes(principal.role)) return { error: "unauthorized" };
    const db = store();
    if (!db) return { error: "transfer_unavailable" };
    const send = name === "prepare_tablet_move";
    if (!db.rateLimit("assistance:" + ip, 40, 600_000)) return { error: "rate_limited" };
    try {
      const row = db.assistance(reference, principal.uuid, { send, staff: principal.role === "transfer_staff" });
      if (!row.sealed) return { state: row.state };
      try {
        const { parent, id, email, recipient = email } = db.openApproval(row.sealed);
        const change = db.transferStatus(parent, id);
        if (change.state !== "sending") {
          db.finishAssistance(reference, false);
          return { state: change.state };
        }
        await mail(recipient, `https://admin.quizgate.app/approve-move#${row.sealed}`, {
          previousLabel: change.previous_label, newLabel: change.new_label, learnerNumber: change.learner_number,
        });
      } catch {
        db.finishAssistance(reference, false);
        return { error: "confirmation_email_unavailable" };
      }
      db.finishAssistance(reference, true);
      return { state: "waiting_for_parent" };
    } catch (error) {
      if (error.status) return { error: "transfer_unavailable" };
      throw error;
    }
  };
}
