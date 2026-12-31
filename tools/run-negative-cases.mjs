#!/usr/bin/env node
// Execute conformance/negative/*.atto against real backends and record
// per-backend evidence in conformance/negative/results.json.
// Dependency-free; run from repo root:
//   node tools/run-negative-cases.mjs
// Backend binaries default to the sibling checkouts under ~/codes/atto-lang
// and can be overridden with ATTO_RS_ATTOC / ATTO_LLVM_COMPILER /
// ATTO_CRANELIFT_COMPILER. The Java backend needs a GraalVM JDK and a
// compiled target/classes plus a Maven dependency classpath file:
//   ATTO_JAVA_BIN (default: GraalVM 25 Homebrew cask), ATTO_JAVA_CLASSES
//   (default: ~/codes/atto-lang/atto-source.java/target/classes),
//   ATTO_JAVA_CP_FILE (default: /tmp/java-cp.txt, from
//   `mvn -o dependency:build-classpath -Dmdep.outputFile=...`).
// A backend whose prerequisites are missing is skipped, not failed.
// Classification: ACCEPTED (exit 0) | REJECTED-RULE (diagnostic names the
// rule) | REJECTED-OTHER (rejected for another reason, e.g. subset).
// A case only earns PASS in the manifest when >=2 backends reject it
// REJECTED-RULE; this runner never upgrades a case by itself.
import {execFileSync, spawnSync} from "node:child_process";
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = join(root, "conformance/negative");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

const RULE_KEYWORDS = {
  "arith-overflow-int": /overflow|checked/i,
  "arith-div-zero": /division|div_zero|divide by zero/i,
  "arith-int-min-div-neg-one": /division_overflow|overflow/i,
  "arith-shift-count": /shift/i,
  "suspend-mutable-loan": /loan|suspend|await/i,
  "blocking-helper": /blocking/i,
  "actor-direct-state-access": /handle_state|sealed/i,
  "actor-loan-escape": /loan|handle_state|escape/i,
  "actor-sync-method-call": /synchronous|sync call|instance method/i,
  "drop-double": /drop/i,
  "drop-use-after": /drop/i,
  "aot-runtime-eval": /eval|runtime/i,
  "aot-jit-fallback": /jit/i,
  // Java rejects the braced else form as "guard cannot mix braced and
  // keyword failure blocks" — the diagnostic names guard and rejects the
  // else form, so it counts as rule-level.
  "guard-else": /guard has no else|no else|guard cannot/i,
  "legacy-ores-extension": /ores|legacy|extension/i,
};

function headSha(repoDir) {
  try {
    return execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], {encoding: "utf8"}).trim();
  } catch { return "unknown"; }
}

const BACKENDS = [
  {
    id: "atto-source.rs",
    binary: process.env.ATTO_RS_ATTOC ?? join(homedir(), "codes/atto-lang/atto-source.rs/target/debug/attoc"),
    repo: join(homedir(), "codes/atto-lang/atto-source.rs"),
    run: (bin, file) => spawnSync(bin, [file, "-o", "/tmp/atto-negative-out.wasm"], {encoding: "utf8"}),
  },
  {
    id: "atto-source.llvm",
    binary: process.env.ATTO_LLVM_COMPILER ?? join(homedir(), "codes/atto-lang/atto-source.llvm/build/oreslang-llvmc"),
    repo: join(homedir(), "codes/atto-lang/atto-source.llvm"),
    run: (bin, file) => spawnSync(bin, [file], {encoding: "utf8"}),
  },
  {
    id: "atto-source.cranelift",
    binary: process.env.ATTO_CRANELIFT_COMPILER ?? join(homedir(), "codes/atto-lang/atto-source.cranelift/target/debug/attoc-cranelift"),
    repo: join(homedir(), "codes/atto-lang/atto-source.cranelift"),
    run: (bin, file) => spawnSync(bin, ["check", file], {encoding: "utf8"}),
  },
  {
    id: "atto-source.java",
    // GraalVM is required: the launcher's NativeBuildMode static init
    // references org.graalvm.nativeimage.ImageInfo.
    binary: process.env.ATTO_JAVA_BIN ?? "/Library/Java/JavaVirtualMachines/graalvm-25.jdk/Contents/Home/bin/java",
    repo: process.env.ATTO_JAVA_REPO ?? join(homedir(), "codes/atto-lang/atto-source.java"),
    available: () => {
      const classes = process.env.ATTO_JAVA_CLASSES ?? join(homedir(), "codes/atto-lang/atto-source.java/target/classes");
      const cpFile = process.env.ATTO_JAVA_CP_FILE ?? "/tmp/java-cp.txt";
      return existsSync(classes) && existsSync(cpFile);
    },
    run: (bin, file) => {
      const classes = process.env.ATTO_JAVA_CLASSES ?? join(homedir(), "codes/atto-lang/atto-source.java/target/classes");
      const cpFile = process.env.ATTO_JAVA_CP_FILE ?? "/tmp/java-cp.txt";
      const cp = `${classes}:${readFileSync(cpFile, "utf8").trim()}`;
      return spawnSync(bin, ["-cp", cp, "dev.atto.lang.launcher.AttoMain", "--check", file], {encoding: "utf8"});
    },
  },
];

const results = {schema_version: 1, generated_by: "tools/run-negative-cases.mjs", cases: {}};
let missing = 0;
for (const backend of BACKENDS) {
  if (!existsSync(backend.binary)) {
    console.error(`SKIP ${backend.id}: binary not found at ${backend.binary}`);
    missing++;
    continue;
  }
  if (backend.available && !backend.available()) {
    console.error(`SKIP ${backend.id}: prerequisites missing`);
    missing++;
    continue;
  }
  for (const c of manifest.cases) {
    const file = join(dir, c.file);
    const r = backend.run(backend.binary, file);
    const rawDiagnostic = ((r.stderr ?? "") + (r.stdout ?? "")).split("\n").find((l) => l.trim()) ?? "";
    // Strip the source location prefix: the file path itself contains the
    // case id (e.g. arith-overflow-int.atto), which would false-positive
    // the rule-keyword test.
    const diagnostic = rawDiagnostic
      .replace(/^.*\.atto:\d+:\d+:\s*/, "")
      .replace(/^oreslang-llvmc:\s*/, "")
      .replace(/^orescranelift:\s*/, "")
      .replace(/\s*\[file: [^\]]+\]\s*$/, "");
    const classification = r.status === 0 ? "ACCEPTED"
      : (RULE_KEYWORDS[c.id]?.test(diagnostic) ? "REJECTED-RULE" : "REJECTED-OTHER");
    results.cases[c.id] ??= {};
    results.cases[c.id][backend.id] = {
      commit: headSha(backend.repo),
      exit_code: r.status,
      classification,
      diagnostic: diagnostic.slice(0, 200),
    };
  }
}
if (missing === BACKENDS.length) {
  console.error("no backend binaries available; results.json not written");
  process.exit(1);
}
writeFileSync(join(dir, "results.json"), JSON.stringify(results, null, 2) + "\n");
for (const [id, per] of Object.entries(results.cases)) {
  console.log(`${id}: ${Object.entries(per).map(([b, v]) => `${b}=${v.classification}`).join(" ")}`);
}
