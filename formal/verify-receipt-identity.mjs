import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const bytes = readFileSync(new URL('./ReceiptIdentityInduction.smt2', import.meta.url));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
if (blob !== '48cd8605d8b88a30b2536640d7d81150a657f3ba') throw new Error('Model identity mismatch');
const model = bytes.toString('utf8');
const expected = [...Array(16).fill('unsat'), ...Array(5).fill('sat')];
const mutants = [
  ['no-slot','(= tokenSlot slot) (= tokenGen g) (<= 0 tokenId) (< tokenId next) (select active tokenId)))','(= tokenGen g) (<= 0 tokenId) (< tokenId next) (select active tokenId)))',5],
  ['no-generation','(= tokenGen g) (<= 0 tokenId) (< tokenId next) (select active tokenId)))','(<= 0 tokenId) (< tokenId next) (select active tokenId)))',6],
  ['replay','(< tokenId next) (select active tokenId)))','(< tokenId next)))',7],
  ['no-clear','(store active tokenId false)','active',8],
  ['clear-peer','(store active tokenId false)','((as const (Array Int Bool)) false)',9],
  ['no-limit','(not closed) (< next lim)))','(not closed)))',11],
  ['early-reclaim','(= op 4) (= p 2) (= count 0)))','(= op 4) (= p 2)))',13],
  ['reuse-generation','(+ g (ite alloc 1 0))','(ite alloc 0 g)',15],
  ['reuse-id','(+ next (ite pin 1 0))','next',4],
  ['bad-refund','(define-fun count2 () Int (ite alloc 0 (+ count (ite pin 1 0) (- (ite release 1 0)))))','(define-fun count2 () Int (ite alloc 0 (+ count (ite pin 1 0) (- (ite release 2 0)))))',10],
];
const dir = mkdtempSync(join(tmpdir(), 'atto-receipt-'));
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
  console.log(JSON.stringify({scope:'abstract-receipt-induction',blob,obligations:16,controls:5,mutations:mutants.length,totalQueries:expected.length*(1+mutants.length)}));
} finally { rmSync(dir,{recursive:true,force:true}); }
