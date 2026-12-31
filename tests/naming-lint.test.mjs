import test from "node:test";
import assert from "node:assert/strict";
import {checkFile} from "../tools/naming-lint.mjs";

test("flags legacy oreslang and .ores in new code", () => {
  assert.ok(checkFile("spec/99-new.md", "See oreslang-source.java for details.").length > 0);
  assert.ok(checkFile("examples/demo.atto", "// load legacy.ores fixture").length > 0);
  assert.ok(checkFile("README.md", "https://github.com/ores-truffle-oreslang/x").length > 0);
});

test("passes clean atto-lang code", () => {
  assert.deepEqual(checkFile("spec/99-new.md", "Use .atto and atto-lang/atto-spec."), []);
});

test("allowlists legacy paths", () => {
  assert.deepEqual(checkFile("legacy/old.md", "oreslang .ores"), []);
  assert.deepEqual(checkFile("spec/19-observed-status-2026-11-03.md", "oreslang-source.java"), []);
});
