import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const obligations = JSON.parse(readFileSync(join(root, "conformance/arithmetic-v1.json"), "utf8"));
const resultsPath = join(root, "conformance/arithmetic-litmus-results.json");

test("arithmetic-v1 obligation file covers the 2026-12-22 arithmetic decision", () => {
  assert.equal(obligations.schema_version, 1);
  assert.equal(obligations.contract, "arithmetic-v1");
  assert.equal(obligations.source, "decisions/2026-12-22-arithmetic.md");
  assert.equal(obligations.status, "NOT_EXECUTED");
  assert.equal(obligations.cases.length, 10);
  const ids = new Set(obligations.cases.map((c) => c.id));
  for (const id of ["LIT-01", "LIT-02", "LIT-03", "LIT-04", "LIT-05", "LIT-06", "LIT-07", "LIT-08", "LIT-09", "LIT-10"]) {
    assert.ok(ids.has(id), `${id} missing`);
  }
  for (const c of obligations.cases) {
    assert.equal(c.status, "NOT_EXECUTED", `${c.id}: single-backend evidence must not promote`);
  }
});

test("litmus source files exist for the runnable cases", () => {
  for (const file of ["sub-overflow.atto", "mul-overflow.atto", "div-trunc.atto", "rem-sign.atto", "shift-negative.atto", "bitwise-no-overflow.atto"]) {
    assert.ok(existsSync(join(root, "conformance/arithmetic-litmus", file)), `${file} missing`);
  }
});

test("litmus results record traps and values honestly", () => {
  assert.ok(existsSync(resultsPath), "conformance/arithmetic-litmus-results.json missing; run tools/run-arith-litmus.mjs");
  const results = JSON.parse(readFileSync(resultsPath, "utf8"));
  assert.equal(results.schema_version, 1);
  assert.equal(results.generated_by, "tools/run-arith-litmus.mjs");
  for (const id of ["LIT-01", "LIT-02", "LIT-04", "LIT-05"]) {
    assert.equal(results.cases[id].trigger, "TRAPPED", `${id}: trigger must trap`);
    assert.equal(results.cases[id].trigger_signal, "SIGTRAP", `${id}: trap must be SIGTRAP`);
  }
  assert.equal(results.cases["LIT-03"].controls.find((c) => c.arg === "2").exit_code, 253, "LIT-03: -7/2 = -3");
  assert.equal(results.cases["LIT-03"].controls.find((c) => c.arg === "3").exit_code, 254, "LIT-03: -7/3 = -2");
  assert.equal(results.cases["LIT-04"].controls.find((c) => c.arg === "2").exit_code, 255, "LIT-04: -7 rem 2 = -1");
  assert.equal(results.cases["LIT-06"].controls.find((c) => c.arg === "10").exit_code, 6, "LIT-06: 12 ^^ 10 = 6");
  for (const id of ["LIT-07", "LIT-08", "LIT-09", "LIT-10"]) {
    assert.equal(results.cases[id].status, "NOT_EXECUTED", `${id}: must stay NOT_EXECUTED`);
    assert.ok(results.cases[id].reason, `${id}: reason required`);
  }
});
