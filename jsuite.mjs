// jsuite.mjs TREE OUT WORKERS [CLASS...]: runs test classes in batches of 25 JVM runs; a batch that ends early is repeated class by class
import fs from "fs"; import path from "path"; import {spawn, execSync} from "child_process";
const [tree, out, workers, ...only] = process.argv.slice(2), S = "/private/tmp/claude-501/s/467283312895/scratchpad", W = process.env.HOME + "/.cache/attolang-work";
const dir = `${process.env.HOME}/${tree}`, J = "java"; const H = process.env.HOME;
const cp = [`${dir}/target/test-classes`, `${dir}/target/classes`, `${H}/probe`, fs.readFileSync(`${H}/${tree}.cp`, "utf8").trim(), fs.readFileSync(`${H}/junit.cp`, "utf8").trim()].join(":");
let cls = only.length ? only : execSync(`git ls-files src/test/java`, {cwd: dir, maxBuffer: 1e9}).toString().split("\n").filter(f => /(Test|Tests|TestCase|\/Test[^/]*)\.java$/.test(f) && fs.existsSync(`${dir}/target/test-classes/` + f.slice(14, -5) + ".class")).map(f => f.slice(14, -5).replaceAll("/", "."));
if (process.env.SHARD) { const [i, k] = process.env.SHARD.split("/").map(Number); cls = cls.filter((_, j) => j % k === i); }
fs.mkdirSync(out, {recursive: true}); const q = []; let n = 0; const size = only.length ? 1 : 25;
for (let i = 0; i < cls.length; i += size) q.push(cls.slice(i, i + size));
const total = q.length, bad = [];
function run(b) { return new Promise(res => { const id = ++n, f = `${out}/r${id}.txt`, log = fs.openSync(`${out}/r${id}.log`, "w");
  const p = spawn(J, ["--enable-native-access=ALL-UNNAMED", "-Dores.runtime.carriers=native", "-Dpolyglot.engine.WarnInterpreterOnly=false", "-Xmx2g", "-cp", cp, "RunTests", f, ...b], {cwd: dir, stdio: ["ignore", log, log], detached: true});
  const t = setTimeout(() => { try { process.kill(-p.pid, "SIGKILL"); } catch {} }, b.length > 1 ? 900e3 : 420e3);
  p.on("exit", c => { clearTimeout(t); fs.closeSync(log); if (c !== 0) { fs.rmSync(f, {force: true}); if (b.length > 1) q.push(...b.map(x => [x])); else bad.push(b[0]); } res(); }); }); }
await Promise.all(Array.from({length: +workers}, async () => { while (q.length) await run(q.shift()); }));
const lines = fs.readdirSync(out).filter(f => /^r\d+\.txt$/.test(f)).flatMap(f => fs.readFileSync(`${out}/${f}`, "utf8").split("\n").filter(Boolean));
fs.writeFileSync(`${out}/all.txt`, lines.sort().join("\n") + "\n" + bad.map(b => "DIED " + b + "\n").join(""));
console.log(tree, cls.length, "classes", lines.filter(l => l.startsWith("ok")).length, "ok", lines.filter(l => l.startsWith("FAIL")).length, "FAIL", lines.filter(l => l.startsWith("skip")).length, "skip", bad.length, "died");
