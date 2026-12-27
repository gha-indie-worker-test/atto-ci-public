// Restricted replay adapter for the two SHA-pinned conditional-return SMT files.
// Not a general SMT-LIB parser. Each query is a flat (push)/(pop) block with
// one-line assertions and one check-sat; the final assertion is the refutation.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const specs = [
  ['conditional-return-terminal-prefix.smt2', '8e002bbe9f67a28d1c73cfa60b0d886592bd383a17a777635f2e75604811bae5', 6, 5],
  ['conditional-return-inductive-prefix.smt2', '4885bde0a9da098af0d3544379a32d84cef620b8e571e1f97520008a3367e4d1', 5, 3],
];
const root = process.argv[2] ?? 'formal';
function solve(source, expected) {
  const r = spawnSync('z3', ['-in', '-smt2'], { input: source, encoding: 'utf8', timeout: 125000, maxBuffer: 1024 * 1024 });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.signal, null);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, expected.map(x => x + '\n').join(''));
}
function premises(source, n, m) {
  let block = null, queries = 0;
  const out = [];
  for (const line of source.split('\n')) {
    if (line === '(push)') {
      assert.equal(block, null, 'nested query');
      block = [];
    } else if (line === '(pop)') {
      assert.ok(block, 'unmatched pop');
      assert.equal(block.at(-1), '(check-sat)');
      const assertions = block.slice(0, -1);
      assert.ok(assertions.length > 0 && assertions.every(x => /^\(assert .+\)$/.test(x)), 'unexpected query grammar');
      if (queries < n) out.push('(push)', ...assertions.slice(0, -1), '(check-sat)', '(pop)');
      queries++;
      block = null;
    } else if (block !== null) {
      block.push(line);
    } else {
      assert.ok(!/^\s*\((?:push|pop|check-sat)\b/.test(line), 'unexpected query outside block');
      out.push(line);
    }
  }
  assert.equal(block, null);
  assert.equal(queries, n + m);
  return out.join('\n');
}
for (const [name, sha, n, m] of specs) {
  const bytes = readFileSync(join(root, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, `${name}: hash`);
  const source = bytes.toString('utf8');
  solve(source, [...Array(n).fill('unsat'), ...Array(m).fill('sat')]);
  solve(premises(source, n, m), Array(n).fill('sat'));
  console.log(`PROOF_REPLAY_PASS file=${name} unsat=${n} mutations=${m} premise_sat=${n}`);
}
