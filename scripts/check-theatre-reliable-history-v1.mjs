import { readFileSync, statSync } from "node:fs";
import { check_history, tests } from "../models/theatre-reliable-history-checker-v1.mjs";
try {
  if (process.argv.length === 3 && process.argv[2] === "--self-test") {
    console.log(JSON.stringify(tests()));
  } else if (process.argv.length === 3) {
    const path = process.argv[2];
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 65536) throw Error("history must be a regular file of at most 64 KiB");
    const r = check_history(JSON.parse(readFileSync(path, "utf8")));
    console.log(JSON.stringify(r));
    process.exitCode = r.status === "LINEARIZABLE" ? 0 : r.status === "NONLINEARIZABLE" ? 1 : 2;
  } else throw Error("use --self-test or one history JSON file");
} catch (e) {
  console.error(String(e.message));
  process.exitCode = 2;
}
