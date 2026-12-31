import { chmodSync } from "node:fs";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Expose a single allow/deny decision without sharing the private family database. */
export function createRetirementGuard(db) {
  const blocked = db.prepare(
    "SELECT 1 FROM installs WHERE uuid=? AND (retired IS NOT NULL OR secret_hash IS NOT NULL)",
  );
  return createServer({ allowHalfOpen: true }, (socket) => {
    let input = "";
    socket.setEncoding("latin1");
    socket.setTimeout(500, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("data", (chunk) => {
      if (input.length + chunk.length > 36) {
        socket.destroy();
        return;
      }
      input += chunk;
    });
    socket.on("end", () => {
      if (!uuidV4.test(input)) {
        socket.destroy();
        return;
      }
      try {
        socket.end(blocked.get(input) ? "0" : "1");
      } catch {
        // An empty response makes Relay retry. Do not log installation IDs.
        socket.destroy();
      }
    });
  });
}

if (import.meta.main) {
  const { QUIZGATE_FAMILY_DB: dbPath, QUIZGATE_LEGACY_RETIREMENT_SOCKET: socketPath } = process.env;
  if (!dbPath || !socketPath) throw new Error("QuizGate retirement guard requires a database and socket path");
  process.umask(0o117);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  createRetirementGuard(db).listen(socketPath, () => chmodSync(socketPath, 0o660));
}
