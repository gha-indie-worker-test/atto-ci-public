// Replay exact baseline and targeted definition-only mutations; no backend claim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const source = readFileSync(new URL("./ActorRuntimeMemoryObservation.smt2", import.meta.url));
const hash = createHash("sha1").update(`blob ${source.length}\0`).update(source).digest("hex");
assert.equal(hash, "dd8488e2de86b3e7199641d5caae0f682d195535");
const expected = [
  "unsat", "unsat", "unsat", "unsat", "unsat", "unsat", "unsat",
  "sat", "sat", "sat", "unsat", "unsat", "unsat", "unsat", "unsat",
  "unsat", "unsat", "sat"
];
assert.equal(process.argv.length, 3, "pass the pinned Z3 executable");
const z3 = process.argv[2];
function solve(input) {
  const r = spawnSync(z3, ["-in", "-smt2"], {
    input, encoding: "utf8", timeout: 60_000, maxBuffer: 1024 * 1024,
    killSignal: "SIGKILL"
  });
  assert.ifError(r.error);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
  assert.match(r.stdout, /^(?:(?:sat|unsat)\n){18}$/);
  return r.stdout.trimEnd().split("\n");
}
const baseline = solve(source);
assert.deepEqual(baseline, expected);
const mutations = [
  ["process-id", "       process-id-matches\n", "       true\n", 13],
  ["actor-id", "       actor-id-matches\n", "       true\n", 12],
  ["process-generation", "       (= process-generation expected-generation)", "       true", 1],
  ["actor-generation", "       (= actor-generation expected-actor-generation)", "       true", 11],
  ["heap-quota", "       (=> private-used-present (<= private-used private-limit))", "       true", 2],
  ["free-bound", "       (=> allocated-present (<= freed allocated))", "       true", 3],
  ["mailbox-presence", "       (=> include-mailbox mailbox-present)", "       true", 4],
  ["stack-presence", "       (=> include-stack stack-present)", "       true", 15],
  ["private-shard-presence", "       (=> include-private-shard private-shard-present)", "       true", 14],
  ["aggregate-equality", "                (= total category-sum)", "                true", 6]
];
const model = source.toString("utf8");
assert.equal(Buffer.from(model, "utf8").compare(source), 0);
const proofStart = model.indexOf("; P1:");
assert.ok(proofStart > 0);
for (const [name, old, replacement, query] of mutations) {
  assert.equal(model.split(old).length, 2, name);
  assert.ok(model.indexOf(old) < proofStart, name);
  assert.notEqual(old, replacement);
  assert.equal(baseline[query - 1], "unsat");
  const changed = model.replace(old, replacement);
  assert.equal(changed.slice(changed.indexOf("; P1:")), model.slice(proofStart));
  const result = solve(changed);
  assert.equal(result[query - 1], "sat", name);
  console.log("MUTANT_DETECTED", name, query);
}
console.log("ACTOR_MEMORY_ABSTRACT_MUTATION_PASS", "baseline=18", "mutants=10", "answers=198");
