#!/usr/bin/env node
// Run a std.async fixture suite against one backend command.
//
//   node bin/std-async-composition-v1.mjs --backend java [--suite <name>] -- <command...>
//
// The suite is a directory in fixtures/, std-async-composition-v1 by default.
//
// The command is run once per fixture with the fixture's absolute path
// appended, e.g. `-- java -cp "$CP" dev.oreslang.launcher.OresMain`.
// Prints one JSON line per case and a summary; exits 1 on any FAIL.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const sep = argv.indexOf("--");
const backendAt = argv.indexOf("--backend");
const suites = ["std-async-composition-v1", "std-async-library-combinators-v1"];
const suite = argv[2] === "--suite" ? argv[3] : suites[0];
if (sep !== (argv[2] === "--suite" ? 4 : 2) || sep === argv.length - 1 || backendAt !== 0
    || !argv[1].trim() || !suites.includes(suite)) {
  console.error("usage: std-async-composition-v1.mjs --backend <name> [--suite <" + suites.join("|") + ">] -- <command...>");
  process.exit(2);
}
const dir = join(root, "fixtures", suite);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const backend = argv[backendAt + 1];
const [cmd, ...cmdArgs] = argv.slice(sep + 1);

import { judge } from "./std-async-judge.mjs";

let failed = 0;
const results = [];
for (const c of manifest.cases) {
  const run = spawnSync(cmd, [...cmdArgs, join(dir, c.source)],
    { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
  const code = run.status;
  const ok = judge(c, run);
  if (!ok) failed++;
  const row = { backend, source: c.source, plan_ids: c.plan_ids,
    result: ok ? "PASS" : "FAIL", exit: code, signal: run.signal, error: run.error?.code,
    // Keep enough for a saved row to be re-judged: JVM warnings alone exceed 400.
    stderr: (run.stderr ?? "").slice(0, 8000), stdout: (run.stdout ?? "").slice(0, 8000) };
  results.push(row);
  console.log(JSON.stringify(row));
}
console.log(JSON.stringify({ backend, total: results.length, passed: results.length - failed, failed }));
process.exit(failed ? 1 : 0);
