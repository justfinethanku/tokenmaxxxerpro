import assert from "node:assert/strict";
import test from "node:test";
import { countComments, withinBudget } from "../scripts/comment-ratchet.mjs";

test("new source files have zero comment budget and JSX comments count", () => {
  const actual = countComments("const view = <div>{/* note */}</div>;", "view.tsx");
  assert.deepEqual(actual, [1, 1]);
  assert.equal(withinBudget(actual), false);
  assert.equal(withinBudget(actual, [1, 1]), true);
});

test("a block comment cannot grow or consume another comment's budget", () => {
  const actual = countComments("/* first\n * second */\nconst value = 1;", "view.ts");
  assert.deepEqual(actual, [1, 2]);
  assert.equal(withinBudget(actual, [1, 1]), false);
  assert.equal(withinBudget([2, 2], [1, 2]), false);
});

test("directives, strings and shell expansions are exempt", () => {
  assert.deepEqual(countComments("// @ts-expect-error\nconst url = 'https://x';", "view.ts"), [0, 0]);
  assert.deepEqual(countComments("#!/usr/bin/env bash\n# shellcheck disable=SC2034\nx=${#a}\n# note", "check.sh"), [1, 1]);
  assert.deepEqual(countComments('name: "value # literal"\n# note', "ci.yml"), [1, 1]);
  assert.deepEqual(countComments("/* note */\na { content: '/* literal */' }", "main.css"), [1, 1]);
});
