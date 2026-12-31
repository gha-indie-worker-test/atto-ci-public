// Abstract proof replay only. Never an Atto compiler/backend certificate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const proofs = Object.freeze([
  ['square-boundary.smt2','c175041d61894a94b651e84cb8a662f46a97166a','UUSSU'],
  ['add-sub-boundary.smt2','7fca3dd554468066313258a9edafdfa3b79dc16f','UUUUSSSS'],
  ['narrow-negate.smt2','586ef366da5c63a0d06e09a16cf57c6cc11b8e8e','UUSSUUSS'],
  ['division-admission.smt2','ea5f9b6193570309e451b97da1e3e13037d7dd50','UUSSSU'],
  ['division-magnitude.smt2','642895a730ddb89546e371cc0c62103f7b4bd08d','UUUUSS'],
  ['multiply-widening.smt2','a7d4275a44c82658277e28ff35491be769f8ba0c','UUUUSSS'],
  ['add-reassociation.smt2','5a8074fd9184ff6e029b9f95417f1f4980242d80','UUUUSSSS'],
  ['add-trap-ordinal.smt2','5a8da4d7da25aadf5c7069aa59a8d0ae1a48e2f4','UUUSSSSS'],
  ['checked-shift-candidate.smt2','a4757039856d9c8d5e4613d91818cb56b730d426','UUUUSSSS'],
  ['right-shift-candidate.smt2','297ce86d68bffdff5127438a7aa2be76d533a533','UUUUSSSS'],
].map(Object.freeze));

export function blobId(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}
export function requireInventory(names) {
  assert.deepEqual(names.filter(n=>n.endsWith('.smt2')).sort(), proofs.map(p=>p[0]).sort(), 'proof inventory mismatch');
}
export function requireBlob(bytes, expected) {
  assert.equal(blobId(bytes), expected, 'proof blob mismatch');
}
export function requireResult(result, pattern) {
  assert.ifError(result.error);
  assert.equal(result.signal, null, 'solver terminated by signal');
  assert.equal(result.status, 0, 'solver exited unsuccessfully');
  assert.equal(result.stderr.trim(), '', 'unexpected solver stderr');
  const expected = [...pattern].map(c=>({U:'unsat',S:'sat'})[c]);
  assert.ok(expected.every(Boolean), 'invalid outcome pattern');
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), expected, 'solver outcomes mismatch');
  return expected.length;
}
export function replay(dir, solver='z3') {
  requireInventory(readdirSync(dir));
  let count=0;
  for (const [name,sha,pattern] of proofs) {
    const path=join(dir,name);
    requireBlob(readFileSync(path),sha);
    const result=spawnSync(solver,[path],{encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
    count+=requireResult(result,pattern);
    console.log(`${name} ${sha} ${pattern}`);
  }
  console.log(`ABSTRACT_PROOF_REPLAY_ONLY ${proofs.length} files ${count} outcomes; NOT_BACKEND_CERTIFIED`);
  return count;
}
if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  replay(fileURLToPath(new URL('.',import.meta.url)),process.argv[2]||'z3');
}
