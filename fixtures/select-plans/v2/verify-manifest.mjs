import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
const m = JSON.parse(readFileSync(root + "manifest.json", "utf8"));
assert.equal(m.schemaVersion, 2);
assert.equal(m.compilerEvidence, "not-executed");
assert.equal(m.kind, "normative-target-corpus-not-execution-evidence");
assert.deepEqual(Object.keys(m.backendStatus).sort(), ["atto","cranelift","forge","hdl","java-graalvm","js","llvm","net","rust","wasm"]);
assert(Object.values(m.backendStatus).every(v => v === "not-executed"));
const expected = ["fair-await.atto","probe-miss.atto","reject-discarded-plan.atto","reject-implicit-await.atto"];
assert.deepEqual(m.cases.map(c => c.file).sort(), expected);
assert.deepEqual(readdirSync(root).filter(x => x.endsWith(".atto")).sort(), expected);
for (const c of m.cases) {
  assert.equal(c.id, c.file.slice(0, -5));
  assert.equal(c.verified, false);
  const raw = readFileSync(root + c.file);
  const sha = createHash("sha1").update(Buffer.from("blob " + raw.length + "\0")).update(raw).digest("hex");
  assert.equal(sha, c.sourceGitBlobSha1);
  if (c.file.startsWith("reject-")) {
    assert.equal(c.outcome, "reject_always");
    assert.equal(c.diagnosticCategory, c.file.includes("implicit") ? "future-result-type-mismatch" : "discarded-dynamic-selection");
  } else {
    assert.equal(c.outcome, "accept_when_lowered");
    assert.equal(c.expectedExit, 0);
    assert.equal(c.expectedStdout, "");
    assert.equal(c.expectedStderr, "");
  }
}
console.log("SELECT_PLAN_V2_INTEGRITY_PASS 4 sources; no compiler evidence");
