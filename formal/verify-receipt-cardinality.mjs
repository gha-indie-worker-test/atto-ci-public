import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const bytes = readFileSync(new URL('./ReceiptCardinalityInduction.smt2', import.meta.url));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
if (blob !== 'ae4bbc36fe6e5f66b9836e0ad13fea668c94e9da') throw new Error('Model identity mismatch');
const model = bytes.toString('utf8');
const expected = [...Array(15).fill('unsat'), ...Array(4).fill('sat')];
const mutants = [
  ['missing-clear','(store active token false)','active',11],
  ['clear-peers','(store active token false)','((as const (Array Int Bool)) false)',14],
  ['double-decrement','(- (ite release 1 0)))))','(- (ite release 2 0)))))',4],
  ['prefix-not-decremented','(- (ite (and release (< token i)) 1 0))','0',4],
  ['reset-while-active','(= op 2) (= count 0)))','(= op 2)))',15],
  ['issue-without-bound','(= op 0) (< next lim)))','(= op 0)))',6],
  ['reuse-id','(+ next (ite issue 1 0))','next',1],
  ['prefix-off-by-one','(and issue (< next i))','(and issue (<= next i))',2],
];
const dir = mkdtempSync(join(tmpdir(), 'atto-cardinality-'));
function solve(name, input) {
  const path = join(dir, `${name}.smt2`);
  writeFileSync(path, input);
  const r = spawnSync('z3', [path], { encoding:'utf8', timeout:60000, maxBuffer:1048576 });
  if (r.error || r.status !== 0 || r.signal || r.stderr !== '') throw new Error(`Solver failed: ${name}; status=${r.status}; signal=${r.signal}; error=${r.error??''}; stderr=${r.stderr??''}; stdout=${r.stdout??''}`);
  const lines = r.stdout.trimEnd().split(/\r?\n/);
  if (lines.length !== expected.length || lines.some(x => x !== 'sat' && x !== 'unsat')) throw new Error(`Invalid solver output: ${name}`);
  return lines;
}
try {
  if (JSON.stringify(solve('baseline', model)) !== JSON.stringify(expected)) throw new Error('Baseline mismatch');
  for (const [name, old, replacement, query] of mutants) {
    if (model.split(old).length !== 2 || expected[query-1] !== 'unsat') throw new Error(`Invalid mutation: ${name}`);
    if (solve(name, model.replace(old,replacement))[query-1] !== 'sat') throw new Error(`Mutation survived: ${name}`);
    console.log(`MUTATION_DETECTED ${name} query=${query}`);
  }
  console.log(JSON.stringify({scope:'abstract-receipt-cardinality',blob,obligations:15,controls:4,mutations:mutants.length,totalQueries:expected.length*(1+mutants.length)}));
} finally { rmSync(dir,{recursive:true,force:true}); }
