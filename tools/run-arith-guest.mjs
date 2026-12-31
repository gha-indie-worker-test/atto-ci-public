#!/usr/bin/env node
// Execute the runtime-checked arithmetic negative cases as compiled guests
// and record trap evidence in conformance/negative/guest-results.json.
//
// The four arithmetic cases are accepted at compile time by LLVM and Java
// (checked arithmetic is a runtime trap, not a compile error), so compile
// classification alone cannot show rejection. This runner emits LLVM IR
// with oreslang-llvmc, links it with clang against a generated C harness
// that calls the guest function with a triggering argument, and records
// the process exit status. A trap is exit 133 (128 + SIGTRAP) on macOS;
// a safe control call must return normally.
//
// Dependency-free; run from repo root:
//   node tools/run-arith-guest.mjs
// Overrides: ATTO_LLVM_COMPILER, ATTO_CLANG. Missing prerequisites skip
// (exit 0 with a SKIP line), never fail. This runner never promotes a
// manifest case: guest evidence on one backend is not the >=2 rule-level
// compile-rejection bar for PASS.
import {execFileSync, spawnSync} from "node:child_process";
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from "node:fs";
import {homedir, tmpdir} from "node:os";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = join(root, "conformance/negative");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

// Triggering argument per case (the value that must trap) and a safe
// control argument that must return normally. int-min is compile-time
// REJECTED-RULE on LLVM, so it has no guest run.
const GUEST_CASES = {
  "arith-overflow-int": {fn: "overflow", trigger: "1", control: "0"},
  "arith-div-zero": {fn: "div_zero", trigger: "0", control: "2"},
  "arith-shift-count": {fn: "bad_shift", trigger: "64", control: "3"},
};

const llvmc = process.env.ATTO_LLVM_COMPILER ?? join(homedir(), "codes/atto-lang/atto-source.llvm/build/oreslang-llvmc");
const clang = process.env.ATTO_CLANG ?? "clang";

if (!existsSync(llvmc)) {
  console.error(`SKIP arith-guest: oreslang-llvmc not found at ${llvmc}`);
  process.exit(0);
}

const llvmRepo = join(homedir(), "codes/atto-lang/atto-source.llvm");
let llvmCommit = "unknown";
try {
  llvmCommit = execFileSync("git", ["-C", llvmRepo, "rev-parse", "HEAD"], {encoding: "utf8"}).trim();
} catch {}

const work = mkdtempSync(join(tmpdir(), "arith-guest-"));
const cases = {};
let failures = 0;

for (const [id, spec] of Object.entries(GUEST_CASES)) {
  const entry = manifest.cases.find((c) => c.id === id);
  if (!entry) { console.error(`SKIP ${id}: not in manifest`); continue; }
  const source = join(dir, entry.file);
  const ir = spawnSync(llvmc, [source], {encoding: "utf8"});
  if (ir.status !== 0) {
    console.error(`SKIP ${id}: oreslang-llvmc rejected at compile time (see results.json)`);
    continue;
  }
  const llPath = join(work, `${id}.ll`);
  writeFileSync(llPath, ir.stdout);
  const run = (arg) => {
    const harness = join(work, `${id}-${arg}.c`);
    writeFileSync(harness, `extern long ${spec.fn}(long);\nint main(void){ return (int)${spec.fn}(${arg}); }\n`);
    const exe = join(work, `${id}-${arg}`);
    const build = spawnSync(clang, ["-O0", llPath, harness, "-o", exe], {encoding: "utf8"});
    if (build.status !== 0) return {built: false, exit_code: null, stderr: build.stderr.slice(0, 200)};
    const r = spawnSync(exe, [], {encoding: "utf8"});
    return {built: true, exit_code: r.status, signal: r.signal ?? null};
  };
  const trigger = run(spec.trigger);
  const control = run(spec.control);
  // spawnSync reports a signal death as status null + signal name.
  const trapped = trigger.built && (trigger.exit_code === 133 || trigger.signal === "SIGTRAP");
  const controlOk = control.built && control.exit_code !== null && control.exit_code !== 133 && control.signal === null;
  if (!trapped || !controlOk) failures++;
  cases[id] = {
    backend: "atto-source.llvm",
    commit: llvmCommit,
    function: spec.fn,
    trigger_arg: spec.trigger,
    trigger: trapped ? "TRAPPED" : "NOT_TRAPPED",
    trigger_exit_code: trigger.exit_code,
    trigger_signal: trigger.signal,
    control_arg: spec.control,
    control_exit_code: control.exit_code,
    control_ok: controlOk,
  };
  console.log(`${id}: trigger ${spec.fn}(${spec.trigger}) exit=${trigger.exit_code} (${trapped ? "TRAPPED" : "NOT_TRAPPED"}), control ${spec.fn}(${spec.control}) exit=${control.exit_code}`);
}

const intMin = manifest.cases.find((c) => c.id === "arith-int-min-div-neg-one");
cases["arith-int-min-div-neg-one"] = {
  backend: "atto-source.llvm",
  commit: llvmCommit,
  guest_run: "NOT_APPLICABLE",
  note: "Compile-time REJECTED-RULE on LLVM (E_DIVISION_OVERFLOW); no guest IR is emitted.",
};

// Second guest backend: atto-source.java (GraalVM). The case files have no
// main, so a harness appends one calling the case function with the
// triggering argument. A GraalVM/polyglot version mismatch (e.g. JDK
// 25.0.4 vs polyglot 25.3.4.1 libgraal UnsatisfiedLinkError) is recorded
// as BLOCKED_ENVIRONMENT, never as a guest rejection. Prerequisites:
// ATTO_JAVA_BIN, ATTO_JAVA_CLASSES, ATTO_JAVA_CP_FILE (see
// tools/run-negative-cases.mjs). Missing prerequisites skip silently.
const javaBin = process.env.ATTO_JAVA_BIN ?? "/Library/Java/JavaVirtualMachines/graalvm-25.jdk/Contents/Home/bin/java";
const javaClasses = process.env.ATTO_JAVA_CLASSES ?? join(homedir(), "codes/atto-lang/atto-source.java/target/classes");
const javaCpFile = process.env.ATTO_JAVA_CP_FILE ?? "/tmp/java-cp.txt";
if (existsSync(javaBin) && existsSync(javaClasses) && existsSync(javaCpFile)) {
  const javaCp = `${javaClasses}:${readFileSync(javaCpFile, "utf8").trim()}`;
  let javaCommit = "unknown";
  try {
    javaCommit = execFileSync("git", ["-C", process.env.ATTO_JAVA_REPO ?? join(homedir(), "codes/atto-lang/atto-source.java"), "rev-parse", "HEAD"], {encoding: "utf8"}).trim();
  } catch {}
  const javaRun = (id, fn, arg) => {
    const entry = manifest.cases.find((c) => c.id === id);
    const body = readFileSync(join(dir, entry.file), "utf8");
    const harness = join(work, `${id}-java.atto`);
    writeFileSync(harness, `${body}\nfnc main() -> int {\n  return ${fn}(${arg});\n}\n`);
    const r = spawnSync(javaBin, ["-cp", javaCp, "dev.atto.lang.launcher.AttoMain", harness], {encoding: "utf8", timeout: 120000});
    const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
    if (/UnsatisfiedLinkError|incompatible with polyglot|Version check failed/.test(out)) {
      return {status: "BLOCKED_ENVIRONMENT", exit_code: r.status, reason: "GraalVM/polyglot version mismatch (libgraal)"};
    }
    if (r.status !== 0) return {status: "REJECTED", exit_code: r.status, diagnostic: out.split("\n").find((l) => l.trim())?.slice(0, 160) ?? ""};
    return {status: "ACCEPTED", exit_code: 0};
  };
  for (const [id, spec] of Object.entries(GUEST_CASES)) {
    const res = javaRun(id, spec.fn, spec.trigger);
    cases[id].java = {commit: javaCommit, ...res};
    console.log(`${id} (java): ${res.status} exit=${res.exit_code}${res.reason ? ` (${res.reason})` : ""}`);
  }
  cases["arith-int-min-div-neg-one"].java = {commit: javaCommit, status: "NOT_APPLICABLE", note: "Compile-time REJECTED-RULE on LLVM; Java --check accepts (runtime-checked)."};
} else {
  console.error("SKIP java guest backend: prerequisites missing");
}

writeFileSync(join(dir, "guest-results.json"), JSON.stringify({
  schema_version: 1,
  generated_by: "tools/run-arith-guest.mjs",
  note: "Guest-execution evidence for runtime-checked arithmetic cases. A TRAPPED trigger with a normal control proves the compiled guest rejects the operation at runtime. Single-backend guest evidence does not promote a manifest case to PASS. Surveyed 2026-12-23 for a second guest backend: java blocked by GraalVM 25.0.4/polyglot 25.3.4.1 libgraal mismatch (downgrade breaks IsolatePolicy); atto-source.net rejects the case syntax (structured main-only profile); atto-source.forge has no checked-division lowering; atto-source.cranelift is stage-0 scalar only; atto-source.rs rejects '/' (S-25 undecided) and '<<<' syntax.",
  cases,
}, null, 2) + "\n");

if (failures > 0) {
  console.error(`${failures} guest case(s) did not trap as expected`);
  process.exit(1);
}
console.log("ARITH_GUEST_OK");
