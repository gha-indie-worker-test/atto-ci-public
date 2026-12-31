import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = join(root, "conformance/negative");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const guest = JSON.parse(readFileSync(join(dir, "guest-results.json"), "utf8"));

test("guest-results.json covers all four arithmetic cases", () => {
  assert.equal(guest.schema_version, 1);
  assert.equal(guest.generated_by, "tools/run-arith-guest.mjs");
  for (const id of ["arith-overflow-int", "arith-div-zero", "arith-int-min-div-neg-one", "arith-shift-count"]) {
    assert.ok(guest.cases[id], `${id}: missing from guest-results.json`);
    assert.match(guest.cases[id].commit, /^[0-9a-f]{40}$/, `${id}: commit must be a full SHA`);
  }
});

test("runtime-checked cases trap as compiled guests with a normal control", () => {
  for (const id of ["arith-overflow-int", "arith-div-zero", "arith-shift-count"]) {
    const c = guest.cases[id];
    assert.equal(c.trigger, "TRAPPED", `${id}: trigger must trap`);
    assert.equal(c.trigger_signal, "SIGTRAP", `${id}: trap must be SIGTRAP`);
    assert.equal(c.control_ok, true, `${id}: control call must return normally`);
    assert.notEqual(c.control_exit_code, null, `${id}: control exit code recorded`);
  }
});

test("int-min division is compile-time rejected, not a guest run", () => {
  assert.equal(guest.cases["arith-int-min-div-neg-one"].guest_run, "NOT_APPLICABLE");
});

test("java guest attempts are recorded honestly (blocked env is not a rejection)", () => {
  for (const id of ["arith-overflow-int", "arith-div-zero", "arith-shift-count"]) {
    const j = guest.cases[id].java;
    assert.ok(j, `${id}: java attempt must be recorded`);
    assert.match(j.commit, /^[0-9a-f]{40}$/, `${id}: java commit must be a full SHA`);
    // Triggering argument must never be ACCEPTED; BLOCKED_ENVIRONMENT
    // (GraalVM/polyglot mismatch) and REJECTED are the honest outcomes.
    assert.ok(["BLOCKED_ENVIRONMENT", "REJECTED"].includes(j.status), `${id}: java status ${j.status}`);
  }
});

test("single-backend guest evidence does not promote arithmetic cases", () => {
  for (const id of ["arith-overflow-int", "arith-div-zero", "arith-int-min-div-neg-one", "arith-shift-count"]) {
    const c = manifest.cases.find((x) => x.id === id);
    assert.equal(c.status, "NOT_EXECUTED", `${id}: guest evidence alone must not promote`);
  }
});
