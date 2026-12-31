#!/usr/bin/env node
// Checked-arithmetic litmus runner (Phase 2 item 15).
//
// Executes the runnable litmus cases in conformance/arithmetic-litmus/
// as compiled LLVM guests and records trap/value evidence in
// conformance/arithmetic-litmus-results.json. Cases LIT-07..LIT-10 are
// not runnable on the LLVM scalar subset (float IEEE, sized types,
// decimal, INT_MIN / -1 compile-time rejection) and are recorded as
// NOT_EXECUTED with a reason, never as PASS.
//
// Single-backend guest evidence does not promote an obligation case in
// conformance/arithmetic-v1.json: two independent backends are required
// before any case may become PASS. Missing prerequisites skip (exit 0),
// never fail. Overrides: ATTO_LLVM_COMPILER, ATTO_CLANG.
import {execFileSync, spawnSync} from "node:child_process";
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from "node:fs";
import {homedir, tmpdir} from "node:os";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = join(root, "conformance/arithmetic-litmus");

// Each case: fn, trigger arg (must trap, or null for value-only cases),
// and controls: [arg, expected int value]. Exit codes are value & 0xff.
const LITMUS = {
  "LIT-01": {file: "sub-overflow.atto", fn: "sub", trigger: "2", controls: [["0", 1]]},
  "LIT-02": {file: "mul-overflow.atto", fn: "mul", trigger: "2", controls: [["1", -1]]},
  "LIT-03": {file: "div-trunc.atto", fn: "div", trigger: null, controls: [["2", -3], ["3", -2]]},
  "LIT-04": {file: "rem-sign.atto", fn: "rem", trigger: "0", controls: [["2", -1]]},
  "LIT-05": {file: "shift-negative.atto", fn: "neg_shift", trigger: "-1", controls: [["3", 8]]},
  "LIT-06": {file: "bitwise-no-overflow.atto", fn: "xor", trigger: null, controls: [["10", 6]]},
};

const NOT_RUNNABLE = {
  "LIT-07": "float/double IEEE 754 semantics not in the LLVM scalar subset",
  "LIT-08": "sized integer types not in the LLVM scalar subset",
  "LIT-09": "decimal/fixed-point not in the LLVM scalar subset",
  "LIT-10": "INT_MIN / -1 is compile-time REJECTED-RULE on LLVM (see conformance/negative/guest-results.json)",
};

const llvmc = process.env.ATTO_LLVM_COMPILER ?? join(homedir(), "codes/atto-lang/atto-source.llvm/build/oreslang-llvmc");
const clang = process.env.ATTO_CLANG ?? "clang";

if (!existsSync(llvmc)) {
  console.error(`SKIP arith-litmus: oreslang-llvmc not found at ${llvmc}`);
  process.exit(0);
}

let llvmCommit = "unknown";
try {
  llvmCommit = execFileSync("git", ["-C", join(homedir(), "codes/atto-lang/atto-source.llvm"), "rev-parse", "HEAD"], {encoding: "utf8"}).trim();
} catch {}

const work = mkdtempSync(join(tmpdir(), "arith-litmus-"));
const results = {};
let failures = 0;

for (const [id, spec] of Object.entries(LITMUS)) {
  const ir = spawnSync(llvmc, [join(dir, spec.file)], {encoding: "utf8"});
  if (ir.status !== 0) {
    console.error(`SKIP ${id}: oreslang-llvmc rejected ${spec.file} at compile time`);
    results[id] = {backend: "atto-source.llvm", commit: llvmCommit, status: "NOT_EXECUTED", reason: "compile-time rejection"};
    continue;
  }
  const llPath = join(work, `${id}.ll`);
  writeFileSync(llPath, ir.stdout);
  const run = (arg) => {
    const harness = join(work, `${id}-${arg}.c`);
    writeFileSync(harness, `extern long ${spec.fn}(long);\nint main(void){ return (int)${spec.fn}(${arg}); }\n`);
    const exe = join(work, `${id}-${arg}`);
    const build = spawnSync(clang, ["-O0", llPath, harness, "-o", exe], {encoding: "utf8"});
    if (build.status !== 0) return {built: false, exit_code: null, signal: null};
    const r = spawnSync(exe, [], {encoding: "utf8"});
    return {built: true, exit_code: r.status, signal: r.signal ?? null};
  };
  const entry = {backend: "atto-source.llvm", commit: llvmCommit, function: spec.fn, controls: []};
  if (spec.trigger !== null) {
    const t = run(spec.trigger);
    entry.trigger_arg = spec.trigger;
    entry.trigger = t.built && (t.exit_code === 133 || t.signal === "SIGTRAP") ? "TRAPPED" : "NOT_TRAPPED";
    entry.trigger_exit_code = t.exit_code;
    entry.trigger_signal = t.signal;
    if (entry.trigger !== "TRAPPED") failures++;
  }
  for (const [arg, expected] of spec.controls) {
    const c = run(arg);
    const ok = c.built && c.signal === null && c.exit_code === (expected & 0xff);
    entry.controls.push({arg, expected, exit_code: c.exit_code, ok});
    if (!ok) failures++;
  }
  entry.status = failures === 0 ? "EXECUTED" : "MISMATCH";
  results[id] = entry;
  console.log(`${id}: trigger=${entry.trigger ?? "n/a"} controls=${entry.controls.map((c) => `${c.arg}->${c.exit_code}${c.ok ? "" : " MISMATCH"}`).join(", ")}`);
}

for (const [id, reason] of Object.entries(NOT_RUNNABLE)) {
  results[id] = {backend: "atto-source.llvm", commit: llvmCommit, status: "NOT_EXECUTED", reason};
}

writeFileSync(join(root, "conformance/arithmetic-litmus-results.json"), JSON.stringify({
  schema_version: 1,
  generated_by: "tools/run-arith-litmus.mjs",
  note: "Checked-arithmetic litmus evidence (Phase 2 item 15). Single-backend LLVM guest evidence does not promote any case in conformance/arithmetic-v1.json to PASS; two independent backends are required.",
  cases: results,
}, null, 2) + "\n");

if (failures > 0) {
  console.error(`${failures} litmus check(s) did not match the decision`);
  process.exit(1);
}
console.log("ARITH_LITMUS_OK");
