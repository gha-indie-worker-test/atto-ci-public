import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

const root = join(import.meta.dirname, "..");
const dir = join(root, "fixtures", "std-async-library-combinators-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const source = c => readFileSync(join(dir, c.source), "utf8");

test("every fixture is listed once and covers a stated requirement", () => {
  assert.deepEqual(manifest.cases.map(c => c.source).sort(),
    readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
  assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
    Object.keys(manifest.requirements).sort());
});

test("the fixtures compose without virtual function members", () => {
  for (const c of manifest.cases) {
    const code = source(c).replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /::(partial|curry|ref|compose)\b/, c.source);
  }
});

test("a late rejection does not satisfy a before_guest_code case", () => {
  const cases = manifest.cases.filter(c => c.expect === "fail");
  assert.ok(cases.length > 0);
  for (const c of cases) {
    assert.ok(c.before_guest_code && source(c).includes('print("ran")'), c.source);
    const early = { status: 1, stdout: "", stderr: c.text };
    assert.ok(judge(c, early));
    assert.equal(judge(c, { ...early, stdout: "ran" }), false);
  }
});

test("the runner refuses an unknown suite", () => {
  const run = spawnSync(process.execPath, [join(root, "bin/std-async-composition-v1.mjs"),
    "--backend", "x", "--suite", "nope", "--", "true"], { encoding: "utf8" });
  assert.equal(run.status, 2);
});
