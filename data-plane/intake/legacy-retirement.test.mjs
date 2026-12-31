import assert from "node:assert/strict";
import { connect } from "node:net";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createRetirementGuard } from "./legacy-retirement.mjs";

test("legacy retirement socket reads current installation state and only returns one bit", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "qg-retire-"));
  const path = join(directory, "guard.sock");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE installs (uuid TEXT PRIMARY KEY, retired INTEGER, secret_hash TEXT)");
  const server = createRetirementGuard(db);
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  server.listen(path);
  await once(server, "listening");
  async function ask(...chunks) {
    const socket = connect(path);
    let response = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => { response += chunk; });
    const closed = new Promise((resolve) => socket.once("close", resolve));
    socket.on("error", (err) => {
      if (err.code !== "ECONNRESET") throw err;
    });
    for (const chunk of chunks) socket.write(chunk);
    socket.end();
    await closed;
    return response;
  }

  const uuid = "01234567-89ab-4def-89ab-0123456789ab";
  const active = "11234567-89ab-4def-89ab-0123456789ab";
  db.prepare("INSERT INTO installs VALUES (?, NULL, NULL)").run(active);
  assert.equal(await ask(uuid), "1");
  assert.equal(await ask(active.slice(0, 15), active.slice(15)), "1");
  db.prepare("INSERT INTO installs VALUES (?, 1, NULL)").run(uuid);
  assert.equal(await ask(uuid), "0");
  db.prepare("UPDATE installs SET secret_hash='managed' WHERE uuid=?").run(active);
  assert.equal(await ask(active), "0");
  assert.equal(await ask(uuid + "\n"), "");
  assert.equal(await ask("invalid"), "");
});
