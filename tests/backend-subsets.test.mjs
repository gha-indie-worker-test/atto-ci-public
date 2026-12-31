import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const doc = readFileSync(new URL("../docs/backend-supported-subsets.md", import.meta.url), "utf8");

const REQUIRED = [
  "atto-source.llvm", "atto-source.cranelift", "atto-source.java",
  "atto-source.net", "atto-source.forge", "atto-source.rs",
  "atto-source.wasm", "atto-source.js", "atto-source.hdl",
  "atto-source.realtime", "atto-source.atto",
];

test("every source repository from spec/11 appears exactly once", () => {
  for (const repo of REQUIRED) {
    const count = doc.split(repo).length - 1;
    assert.equal(count, 1, `${repo} must appear exactly once, found ${count}`);
  }
});

test("status values are from the allowed set and no row overclaims", () => {
  const rows = doc.split("\n").filter((l) => l.startsWith("| ") && l.includes("`atto-source."));
  assert.equal(rows.length, REQUIRED.length);
  for (const row of rows) {
    assert.match(row, /\b(GUEST_TESTED|HOST_ONLY|NOT_VERIFIED|REJECTED)\b/, `row missing status: ${row}`);
    assert.doesNotMatch(row, /GUEST_TESTED/, `row must not claim GUEST_TESTED before Phase 2 evidence: ${row}`);
  }
});
