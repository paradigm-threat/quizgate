import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const SITE_ORIGIN = "https://quizgate.app";

test("public /mcp submit_feedback works over HTTP from the site origin", { timeout: 12_000 }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "quizgate-fbhttp-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  Object.assign(process.env, {
    HOME: root,
    QUIZGATE_AUTH_DIR: join(root, "auth"),
    QUIZGATE_BATCH_DIR: join(root, "batches"),
    QUIZGATE_CACHE_DIR: join(root, "media"),
    QUIZGATE_QUEUE_DIR: join(root, "queue"),
    QUIZGATE_USERS_ROOT: join(root, "tip"),
    QUIZGATE_FEEDBACK_DIR: join(root, "feedback"),
    QUIZGATE_FEEDBACK_PEPPER: "http-pepper",
    QUIZGATE_FEEDBACK_VERIFY: "0",
    QUIZGATE_FEEDBACK_TRIAGE_TOKEN: "http-triage-token-0123456789",
    QUIZGATE_GATEWAY_URL: "",
    QUIZGATE_TIP_REMOTE: "",
    QUIZGATE_ADMIN_ORIGIN: "https://admin.quizgate.app",
  });
  delete process.env.QUIZGATE_IRC_HOST;

  const { createIntakeServer } = await import("./server.mjs");
  const server = createIntakeServer({});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  const rpc = (body, { headers = {}, raw } = {}) =>
    fetch(base + "/mcp", {
      method: "POST",
      signal: t.signal,
      headers: { origin: SITE_ORIGIN, "content-type": "application/json", ...headers },
      body: raw ?? JSON.stringify(body),
    });
  const submit = (message, headers) =>
    rpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "submit_feedback",
          arguments: { message, target: { type: "site", screen: "/support" }, source: "web" },
        },
      },
      { headers },
    );

  // No Authorization header: public tools list, CORS echoes the site origin.
  const list = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(list.status, 200);
  assert.equal(list.headers.get("access-control-allow-origin"), SITE_ORIGIN);
  assert.deepEqual((await list.json()).result.tools.map((x) => x.name), ["submit_feedback"]);

  const ok = await submit("The support page link is broken", { "x-forwarded-for": "203.0.113.50" });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.result.structuredContent.ok, true);
  assert.match(body.result.structuredContent.id, /^fb-[a-f0-9]{8}$/);

  // A spoofed leading X-Forwarded-For entry does not dodge the limit: the last hop counts.
  let status = 200;
  for (let i = 0; i < 8 && status === 200; i++) {
    const r = await submit(`flood message number ${i}`, {
      "x-forwarded-for": `10.0.0.${i}, 203.0.113.50`,
    });
    status = r.status;
    if (status === 429) {
      assert.ok(Number(r.headers.get("retry-after")) >= 1);
    }
  }
  assert.equal(status, 429);

  // Oversized anonymous bodies are refused before parsing.
  const big = await rpc(null, { raw: JSON.stringify({ pad: "x".repeat(70 * 1024) }) });
  assert.equal(big.status, 413);

  // Triage token is not usable as a public caller; a wrong token is 401.
  const bad = await rpc(
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { headers: { authorization: "Bearer wrong-token" } },
  );
  assert.equal(bad.status, 401);
  const tri = await rpc(
    { jsonrpc: "2.0", id: 3, method: "tools/list" },
    { headers: { authorization: "Bearer http-triage-token-0123456789" } },
  );
  assert.ok((await tri.json()).result.tools.some((x) => x.name === "feedback_triage"));
});
