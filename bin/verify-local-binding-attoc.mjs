// Executable .atto conformance for a compiler exposing: attoc file.atto -o guest.wasm
// This adapter is only for compatible CLIs, not an assertion that every backend
// has identical flags. Run with: ATTOC=/absolute/path/to/attoc node bin/verify-local-binding-attoc.mjs
import assert from 'node:assert/strict';
import { verifyRejection, validateCases, executeGuest } from './local-binding-evidence.mjs';
import { validateCases as validateSharedCases, requireNormalExit } from './binding-runner-admission.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Select one checked-in contract without allowing arbitrary file paths.
const contractFile = process.env.ATTO_CONTRACT || 'local-binding-mutability-v1.json';
if (!['local-binding-mutability-v1.json', 'local-const-evaluation-v1.json'].includes(contractFile)) {
  throw new Error('unknown ATTO_CONTRACT');
}
const contract = JSON.parse(fs.readFileSync(path.join(root, 'contracts', contractFile), 'utf8'));
const isConst = contractFile === 'local-const-evaluation-v1.json';
assert.equal(contract.schema, isConst ? 'atto.local-const-evaluation.v1' : 'atto.local-binding-mutability.v1');
validateCases(contract.required_cases, isConst ? 'const' : 'bindings', isConst ? 9 : 11);
validateSharedCases(contract.required_cases);
const compiler = process.env.ATTOC;
if (!compiler) throw new Error('ATTOC must point to the native Atto compiler binary');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atto-bindings-'));
let passed = 0;
try {
  for (const item of contract.required_cases) {
    const source = path.join(root, item.path);
    const artifact = path.join(tmp, item.id + '.wasm');
    const run = spawnSync(compiler, [source, '-o', artifact], { encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL', maxBuffer: 1048576 });
    requireNormalExit(run);
    if (item.kind === 'fail') {
      verifyRejection(run, fs.existsSync(artifact), item.expected_error, source);
    } else {
      assert.equal(run.signal, null, 'compiler terminated by signal');
      assert.equal(run.status, 0, item.id + ': ' + run.stderr);
      executeGuest(artifact, item.expected_exit);
    }
    console.log(item.id + ': PASS');
    passed++;
  }
  console.log((contractFile.includes('const') ? 'Constant conformance: ' : 'Binding conformance: ') + passed + '/' + contract.required_cases.length + ' passed');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
