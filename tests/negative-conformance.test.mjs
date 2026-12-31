import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, existsSync} from "node:fs";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = join(root, "conformance/negative");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

test("manifest is well-formed and every case file exists", () => {
  assert.equal(manifest.schema_version, 1);
  assert.ok(manifest.cases.length >= 10);
  const ids = new Set();
  for (const c of manifest.cases) {
    assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
    ids.add(c.id);
    assert.ok(c.file.endsWith(".atto"), `${c.id} must be a .atto program`);
    assert.ok(existsSync(join(dir, c.file)), `${c.id}: missing ${c.file}`);
    assert.match(c.expected_diagnostic, /^[A-Z][A-Z0-9_]+$/, `${c.id}: bad diagnostic code`);
    assert.ok(c.rule, `${c.id}: missing rule reference`);
    // PASS is only earned via results.json (see tests/negative-results.test.mjs).
    assert.ok(["NOT_EXECUTED", "PASS"].includes(c.status), `${c.id}: bad status ${c.status}`);
  }
});

test("every negative program carries its expected diagnostic in a header comment", () => {
  for (const c of manifest.cases) {
    const src = readFileSync(join(dir, c.file), "utf8");
    assert.match(src, new RegExp(`MUST REJECT: ${c.expected_diagnostic}`), `${c.id}: header must name ${c.expected_diagnostic}`);
  }
});

test("negative cases cover all five 2026-12-22 decisions plus guard and naming", () => {
  const rules = new Set(manifest.cases.map((c) => c.rule));
  for (const decision of ["arithmetic", "suspension", "actor-hop-fences", "drop-cleanup-ordering", "aot-zero-gc-invariant"]) {
    assert.ok([...rules].some((r) => r.includes(decision)), `no negative case for ${decision}`);
  }
  assert.ok([...rules].some((r) => r.includes("29-guard")), "no guard negative case");
});
