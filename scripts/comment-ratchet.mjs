import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Lang, parse, registerDynamicLanguage } from "@ast-grep/napi";
import bash from "@ast-grep/lang-bash";
import yaml from "@ast-grep/lang-yaml";

registerDynamicLanguage({ bash, yaml });

const languages = new Map([
  [".js", Lang.JavaScript], [".mjs", Lang.JavaScript], [".cjs", Lang.JavaScript],
  [".jsx", Lang.JavaScript], [".ts", Lang.TypeScript], [".tsx", Lang.Tsx],
  [".css", Lang.Css], [".html", Lang.Html], [".svg", Lang.Html],
  [".sh", "bash"], [".bash", "bash"], [".yml", "yaml"], [".yaml", "yaml"],
]);
const directive = /^(?:[!]|\/?\s*<reference\b|[*#@\s]*(?:@(?:ts-(?:check|nocheck|ignore|expect-error)|jsx(?:ImportSource|Runtime|Frag)?|jest-environment|vite-ignore|license|preserve)\b|[#@]__PURE__|eslint-(?:disable|enable|env)\b|shellcheck\s+(?:disable|shell|source|source-path|external-sources)\b|prettier-ignore\b|stylelint-(?:disable|enable)\b|(?:istanbul|c8|v8) ignore\b|source(?:Mapping)?URL\s*=|SPDX-License-Identifier\b|Copyright\b|MIT License\b|Apache License\b))/i;

export function countComments(source, file) {
  const root = parse(languages.get(extname(file)), source).root();
  const stack = [root];
  let count = 0;
  let lines = 0;
  while (stack.length) {
    const node = stack.pop();
    if (node.kind() === "comment") {
      const value = node.text();
      const content = value.replace(/^(?:\/\/|\/\*|<!--|#)/, "").trim();
      if (!(value.startsWith("#!") && node.range().start.line === 0) && !directive.test(content)) {
        count += 1;
        lines += value.split(/\r\n|\n|\r/).length;
      }
    } else {
      stack.push(...node.children());
    }
  }
  return [count, lines];
}

export function withinBudget([count, lines], [maxCount, maxLines] = [0, 0]) {
  return count <= maxCount && lines <= maxLines;
}

function main() {
  const budgetPath = ".comment-ratchet.json";
  const budget = JSON.parse(readFileSync(budgetPath, "utf8"));
  const next = {};
  const trackedAndNew = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .toString().split("\0");
  for (const file of new Set(trackedAndNew.sort())) {
    if (!languages.has(extname(file)) || !existsSync(file)) continue;
    const actual = countComments(readFileSync(file, "utf8"), file);
    const limit = Object.hasOwn(budget, file) ? budget[file] : undefined;
    if (!withinBudget(actual, limit)) {
      console.error(`${file}: ${actual.join("/")} comments/lines exceeds ${(limit ?? [0, 0]).join("/")}`);
      process.exitCode = 1;
    }
    if (actual[0]) next[file] = actual;
  }
  if (!process.exitCode && process.argv[2] === "--tighten") {
    writeFileSync(budgetPath, JSON.stringify(next, null, 2) + "\n");
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
