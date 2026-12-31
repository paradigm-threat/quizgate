import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const exclude = new Set(["dist", "key-build", "vercel.json"]);
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const name of readdirSync(".")) {
  if (name.startsWith(".") || exclude.has(name)) continue;
  cpSync(name, `dist/${name}`, {
    recursive: true,
    filter: (path) => !/\/parent-key\.(?:generated\.js|mjs|test\.mjs)$/.test(path),
  });
}
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["./key-build/parent-key.mjs"],
  bundle: true,
  platform: "browser",
  format: "esm",
  legalComments: "eof",
  outfile: "dist/admin/parent-key.generated.js",
});
