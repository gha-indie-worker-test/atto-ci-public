import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const cases = [
  ['signed-i64-reference.smt2', '039af00bf4ac4a8a7560e86e824c46869ba033f6238100dccfd98e559f79d5c4', 7, 3],
  ['signed-i64-bitvector.smt2', '3532e0ae96c2b25dc295d76953505c27a378e4828e9ac1b83033d46d9ae2a212', 8, 3],
  ['checked-i64-add-sub-neg.smt2', 'd19cf92b9daae6ca29e4578cf7bdc836848c28ef0d61802d3cb24c407358caae', 6, 3],
  ['checked-i64-shift.smt2', '65f72beedd7cbc67ed902dc0716b7d3fff37c15c2c5fa2e292526dcfcd7cdf50', 6, 3],
  ['checked-i64-reassociation.smt2', '9f7281b71eb6c5822c75ffa5571bfd338461de29fb8cda911d7311065a00b712', 6, 3],
  ['checked-i64-power-of-two.smt2', '70ee0cfde2db02d5f88b62ee0b9ea3c3684a81c3038a5ef2a5c1b79eca3471f4', 4, 3],
];
for (const [name, hash, unsat, sat] of cases) {
  const path = fileURLToPath(new URL(name, import.meta.url));
  const bytes = readFileSync(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, `${name}: source hash`);
  const r = spawnSync(process.env.Z3 || 'z3', ['-smt2', path], { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
  assert.ifError(r.error);
  assert.equal(r.status, 0, `${name}: solver failed (${r.signal ?? r.stderr})`);
  assert.equal(r.stderr.trim(), '', `${name}: unexpected solver stderr`);
  const expected = [...Array(unsat).fill('unsat'), ...Array(sat).fill('sat')];
  assert.deepEqual(r.stdout.trim().split(/\s+/), expected, `${name}: exact proof/control sequence`);
  console.log(`${name}: ${unsat} UNSAT, ${sat} SAT controls`);
}
console.log('Reference proofs only; no compiler execution or parity certification.');
