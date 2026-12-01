// After `next build`: each payment and fulfillment route's function trace
// must carry the PDF font engine and the vendored fonts, and the engine must
// load from a folder that holds only the traced files. This is the failure
// that reached production on Nov 6 2026 (`Cannot find module
// '@pdf-lib/fontkit'`) while the build passed. Same proof as
// tests/font-packaging-testing.md, "Local output-tracing proof".
import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const project = process.cwd();
const routes = [
  "api/protocol/free",
  "api/protocol/download",
  "api/paypal/create-order",
  "api/paypal/capture-order",
];
const required = [
  "node_modules/@pdf-lib/fontkit/package.json",
  "node_modules/@pdf-lib/fontkit/dist/fontkit.umd.js",
  "assets/fonts/NotoSans-Regular.ttf",
  "assets/fonts/NotoSans-Bold.ttf",
  "assets/fonts/NotoSansSC-Regular.ttf",
  "assets/fonts/NotoEmoji-Regular.ttf",
];
const results = [];

for (const route of routes) {
  const nft = resolve(project, `.next/server/app/${route}/route.js.nft.json`);
  const sandbox = mkdtempSync(join(tmpdir(), "fulfillment-trace-"));
  try {
    const files = JSON.parse(readFileSync(nft, "utf8")).files.map((file) =>
      relative(project, resolve(dirname(nft), file)),
    );
    const missing = required.filter((item) => !files.includes(item));
    assert.deepEqual(missing, [], `trace is missing ${missing.join(", ")}`);

    for (const rel of files) {
      if (rel.startsWith("..")) continue;
      mkdirSync(dirname(join(sandbox, rel)), { recursive: true });
      copyFileSync(join(project, rel), join(sandbox, rel));
    }
    copyFileSync(join(project, "package.json"), join(sandbox, "package.json"));

    const loaded = createRequire(join(sandbox, "package.json"))("@pdf-lib/fontkit");
    const fontkit = typeof loaded.create === "function" ? loaded : loaded.default;
    assert.equal(typeof fontkit.create, "function", "fontkit has no create()");
    const emoji = fontkit.create(readFileSync(join(sandbox, "assets/fonts/NotoEmoji-Regular.ttf")));
    const sc = fontkit.create(readFileSync(join(sandbox, "assets/fonts/NotoSansSC-Regular.ttf")));
    assert.equal(emoji.hasGlyphForCodePoint(0x1f680), true, "emoji font cannot draw 🚀");
    assert.equal(sc.hasGlyphForCodePoint("张".codePointAt(0)), true, "Chinese font cannot draw 张");
    results.push({ route, ok: true, detail: `${files.length} traced files; fontkit loads alone` });
  } catch (error) {
    results.push({ route, ok: false, detail: error.message.split("\n")[0] });
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  /${r.route} — ${r.detail}`);
const failed = results.filter((r) => !r.ok);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Function traces: ${results.length - failed.length}/${results.length} routes carry the PDF font engine\n\n| | Route | Detail |\n|---|---|---|\n${results
      .map((r) => `| ${r.ok ? "✅" : "❌"} | /${r.route} | ${r.detail.replace(/\|/g, "\\|")} |`)
      .join("\n")}\n\n`,
  );
}
process.exit(failed.length ? 1 : 0);
