// node run.mjs COMMAND [ARG...]
// Runs COMMAND ARG... FILE for each program and compares the lines the program
// printed with the outcomes the specification allows. COMMAND must compile the
// file and run it. Lines starting with a program's own words are compared; the
// rest is compiler and runtime output.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('usage: node run.mjs COMMAND [ARG...]');
  process.exit(2);
}
const at = name => fileURLToPath(new URL(name, import.meta.url));
let failed = 0;
for (const { file, allowed, rule } of JSON.parse(readFileSync(at('manifest.json'), 'utf8')).cases) {
  const run = spawnSync(command, [...args, at(file)], { encoding: 'utf8', timeout: 120_000 });
  const lines = `${run.stdout ?? ''}`.split('\n').filter(line => /^(sink got|paid|total) \d+$/.test(line));
  // A program that printed nothing did not run, whatever the reason.
  const ok = allowed.some(want => want.join('\n') === lines.join('\n'));
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file}: ${lines.join(', ') || `no output (${run.error?.message ?? `exit ${run.status}`})`}`);
  if (!ok) console.log(`     ${rule}\n     allowed: ${allowed.map(want => want.join(', ')).join(' | ')}`);
}
process.exit(failed ? 1 : 0);
