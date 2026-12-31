// Test replay admission independently of Z3. The fixture solver is not proof evidence.
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const files = [
  'bounded-positive-quotient-step-invariants-v1.smt2',
  'bounded-positive-quotient-loop-bounds-v1.smt2',
  'bounded-positive-quotient-composition-v1.smt2',
  'bounded-positive-quotient-quic-varint-v1.smt2',
];
const gate = 'check-bounded-positive-quotient-v1.mjs';
const local = name => fileURLToPath(new URL(name, import.meta.url));
const expected = [
  Array(7).fill('unsat'), Array(7).fill('unsat'),
  ['sat','unsat','unsat','unsat','sat','unsat','unsat'],
  [1,2,4,8].flatMap(w => ['sat', ...Array(w+1).fill('unsat')]),
];
const cases = [
  ['baseline', true], ['unknown', false], ['unexpected-sat', false],
  ['truncated', false], ['extra-output', false], ['stderr', false],
  ['exit', false], ['signal', false], ['changed-proof', false],
  ['absent-solver', false],
];
for (const [mode, accepted] of cases) test(`proof replay: ${mode}`, () => {
  const dir = mkdtempSync(join(tmpdir(), 'atto-proof-replay-'));
  try {
    for (const file of [...files,gate]) copyFileSync(local(file), join(dir,file));
    if (mode === 'changed-proof') writeFileSync(join(dir,files[0]), Buffer.concat([readFileSync(join(dir,files[0])), Buffer.from('\n; modified\n')]));
    if (mode !== 'absent-solver') {
      const script = `#!${process.execPath}\nconst fs = require('node:fs');\nconst input = fs.readFileSync(0);\nconst files = ${JSON.stringify(files)};\nconst expected = ${JSON.stringify(expected)};\nconst i = files.findIndex(f => input.equals(fs.readFileSync(require('node:path').join(__dirname,f))));\nif (i < 0) process.exit(2);\nlet out = expected[i].slice();\nif (i === 3) {\n  switch (${JSON.stringify(mode)}) {\n    case 'unknown': out[1]='unknown'; break;\n    case 'unexpected-sat': out[1]='sat'; break;\n    case 'truncated': out.pop(); break;\n    case 'extra-output': out.push('unsat'); break;\n    case 'stderr': console.error('diagnostic'); break;\n    case 'exit': process.exit(7); break;\n    case 'signal': process.kill(process.pid, 'SIGTERM'); break;\n  }\n}\nconsole.log(out.join('\\n'));\n`;
      writeFileSync(join(dir,'z3'),script);
      chmodSync(join(dir,'z3'),0o700);
    }
    // Only the fixture directory is searched. Node itself uses an absolute path.
    const result = spawnSync(process.execPath,[join(dir,gate)],{encoding:'utf8',env:{...process.env,PATH:dir},timeout:10000});
    assert.ifError(result.error);
    assert.equal(result.signal,null);
    assert.equal(result.status===0,accepted,`${mode}: ${result.stdout}\n${result.stderr}`);
    assert.equal(result.stdout.includes('PASS: 38 UNSAT obligations and 6 SAT controls'),accepted);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
