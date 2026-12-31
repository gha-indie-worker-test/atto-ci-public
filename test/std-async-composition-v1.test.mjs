import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "fixtures", "std-async-composition-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

test("std.async fixtures: manifest is consistent", () => {
  assert.equal(manifest.schema, "atto.std-async-composition.v1");
  const seen = new Set();
  for (const c of manifest.cases) {
    assert.ok(existsSync(join(dir, c.source)), `missing ${c.source}`);
    assert.ok(!seen.has(c.source), `duplicate ${c.source}`);
    seen.add(c.source);
    assert.ok(["stdout", "stdout_contains", "fail"].includes(c.expect), c.expect);
    assert.ok(c.text.length > 0 || c.expect === "stdout", `empty oracle for ${c.source}`);
    assert.ok(c.plan_ids.length > 0, `no plan id for ${c.source}`);
  }
  for (const id of ["A02", "A03", "A04", "A05", "A08", "A18"]) {
    assert.ok(manifest.cases.some(c => c.plan_ids.includes(id)), `plan ${id} uncovered`);
  }
});

test("std.async fixtures: callable names are snake_case", () => {
  for (const c of manifest.cases) {
    const src = readFileSync(join(dir, c.source), "utf8");
    for (const [, name] of src.matchAll(/Future\.([A-Za-z_]+)\(/g)) {
      assert.match(name, /^[a-z][a-z0-9_]*$/, `${c.source}: Future.${name}`);
    }
  }
});

test("std.async fixtures: backend claims cite evidence", () => {
  for (const [backend, entry] of Object.entries(manifest.historical_backends)) {
    if (entry.status === "NOT_EXECUTED") continue;
    assert.ok(entry.evidence, `${backend} claims ${entry.status} without evidence`);
    const ev = JSON.parse(readFileSync(join(import.meta.dirname, "..", entry.evidence), "utf8"));
    assert.equal(ev.backend, backend);
    assert.equal(ev.status, entry.status);
    assert.deepEqual(ev.cases.map(c => c.source).sort(),
        manifest.cases.slice(0,14).map(c => c.source).sort());
    assert.ok(ev.cases.every(c => Number.isInteger(c.exit) && c.exit >= 0));
    assert.equal(ev.summary.total, 14);
    assert.match(ev.compiler.head, /^[0-9a-f]{40}$/);
    if (entry.status === "REJECTS_UNSUPPORTED") {
      // Fail-closed claim: every case rejected, never an artifact.
      assert.equal(ev.summary.rejected_without_artifact, 14);
      assert.equal(ev.summary.unexpected_accept, 0);
      assert.ok(ev.cases.every(c => c.exit !== 0 && c.artifact_emitted === false));
    } else {
      assert.equal(ev.summary.failed, 0);
    }
  }
});

import { judge } from "../bin/std-async-judge.mjs";
test("the local Java single-worker receipt satisfies every current oracle", () => {
  const ev = JSON.parse(readFileSync(join(dir, "../../evidence/std-async-composition-v1-java-single-20261231.json"), "utf8"));
  assert.equal(ev.mode, "single");
  assert.match(ev.compiler.head, /^[a-f0-9]{40}$/);
  assert.deepEqual(ev.cases.map(r => r.source), manifest.cases.map(c => c.source));
  ev.cases.forEach((r, i) => assert.ok(judge(manifest.cases[i], {...r, status: r.exit}), r.source));
});
test("negative oracles reject crashes, timeouts, unsupported and launch errors", () => {
  const c = {expect:"fail", text:"kaboom"};
  const normal = {status:1, stderr:"kaboom"};
  assert.ok(judge(c,normal));
  for (const patch of [{status:null},{signal:"SIGTERM"},{error:{code:"ETIMEDOUT"}},
      {status:127},{status:137},{status:0},{stderr:"E_UNSUPPORTED kaboom"},
      {stdout:"ka",stderr:"boom"}]) assert.equal(judge(c,{...normal,...patch}),false);
});
test("historical guest receipts cannot qualify new fixtures or thread modes", () => {
  assert.equal(manifest.cases.length,156);
  for (const [name, entry] of Object.entries(manifest.backends)) {
    if (entry.status === "NOT_EXECUTED") continue;
    for (const mode of ["single","multi"]) {
      const ev = JSON.parse(readFileSync(join(dir,"../..",entry[mode]),"utf8"));
      assert.equal(ev.backend,name);
      assert.equal(ev.mode,mode);
      assert.match(ev.compiler.head,/^[a-f0-9]{40}$/);
      assert.deepEqual(ev.cases.map(r=>r.source),manifest.cases.map(c=>c.source));
      ev.cases.forEach((r,i) => assert.ok(judge(manifest.cases[i],{...r,status:r.exit})));
    }
  }
});
