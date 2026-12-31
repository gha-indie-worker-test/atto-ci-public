import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const bytes = readFileSync(new URL('./ContinuationCapacityInduction.smt2', import.meta.url));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
if (blob !== 'a2d081000b03163d90a88ca97a6e9d93fc248f36') throw new Error('Unexpected model blob');
const model = bytes.toString('utf8');
const expected = [...Array(12).fill('unsat'), ...Array(4).fill('sat')];
const mutants = [
  ['unbounded-admission','(< (+ rest (charge p)) cap)','true',5],
  ['closed-admission','(= p 0) (not closed) (<','(= p 0) (<',4],
  ['early-reclaim','(= op 4) (= p 2) (= pins 0)','(= op 4) (= p 2)',6],
  ['early-refund','(or (= phase 1) (= phase 2)) 1 0','(= phase 1) 1 0',7],
  ['unauthorized-release','(> pins 0) authorized','(> pins 0)',8],
  ['peer-write','(define-fun rest2 () Int rest)','(define-fun rest2 () Int (+ rest 1))',10],
  ['closed-drain-block','(= op 4) (= p 2) (= pins 0)','(= op 4) (= p 2) (= pins 0) (not closed)',12],
];
const dir = mkdtempSync(join(tmpdir(), 'atto-capacity-'));
function solve(name, input) {
  const path = join(dir, `${name}.smt2`);
  writeFileSync(path, input);
  const r = spawnSync('z3', [path], { encoding:'utf8', timeout:60000, maxBuffer:1048576 });
  if (r.error || r.status !== 0 || r.signal || r.stderr !== '') throw new Error(`Solver failed: ${name}`);
  const lines = r.stdout.trimEnd().split(/\r?\n/);
  if (lines.length !== expected.length || lines.some(x => x !== 'sat' && x !== 'unsat')) throw new Error(`Invalid solver output: ${name}`);
  return lines;
}
try {
  const base = solve('baseline', model);
  if (JSON.stringify(base) !== JSON.stringify(expected)) throw new Error('Baseline mismatch');
  for (const [name, old, replacement, query] of mutants) {
    if (model.split(old).length !== 2 || expected[query-1] !== 'unsat') throw new Error(`Invalid mutation: ${name}`);
    const result = solve(name, model.replace(old,replacement));
    if (result[query-1] !== 'sat') throw new Error(`Mutation survived: ${name}`);
    console.log(`MUTATION_DETECTED ${name} query=${query}`);
  }
  console.log(JSON.stringify({scope:'abstract-capacity-induction',blob,obligations:12,controls:4,mutations:mutants.length,totalQueries:expected.length*(1+mutants.length)}));
} finally { rmSync(dir,{recursive:true,force:true}); }
