import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {verifyApprovedCompiler, COMPILER_FILE} from './check-approved-compiler.mjs';

const compilerBytes = await readFile(COMPILER_FILE);
const DIGEST = createHash('sha256').update(compilerBytes).digest('hex');
const valid = {
  reviewedSha: DIGEST, requestedSha: DIGEST, confirmed: 'yes',
  event: 'workflow_dispatch', ref: 'refs/heads/main',
  repository: 'atto-lang/atto-lang.github.io', compilerBytes
};
test('explicitly reviewed digest authorizes exact compiler bytes only on manual main',()=>{
  const receipt = verifyApprovedCompiler(valid);
  assert.deepEqual(receipt, {verified:true,compiler_sha256:DIGEST,bytes:compilerBytes.length});
});
test('missing, false, stale or malformed independent approval always blocks',()=>{
  for(const changes of [
    {reviewedSha:undefined},{reviewedSha:''},
    {reviewedSha:'f'.repeat(64)},{reviewedSha:DIGEST.toUpperCase()},
    {requestedSha:'f'.repeat(64)},{requestedSha:''},
    {requestedSha:undefined},{requestedSha:'a'.repeat(63)},
    {reviewedSha:'f'.repeat(64),requestedSha:'f'.repeat(64)}
  ]) {
    assert.throws(()=>verifyApprovedCompiler({...valid,...changes}),/Blocked/);
  }
});
test('revocation or change between build and deployment must fail',()=>{
  // Simulates the independently administered digest changing while an
  // already tested and uploaded artifact waits for environment approval.
  assert.equal(verifyApprovedCompiler(valid).verified,true);
  assert.throws(()=>verifyApprovedCompiler({...valid,reviewedSha:'0'.repeat(64)}),/Blocked/);
  assert.throws(()=>verifyApprovedCompiler({...valid,requestedSha:'0'.repeat(64)}),/Blocked/);
});
test('only true confirmed workflow_dispatch to public main is authorized',()=>{
  for(const changes of [
    {event:'pull_request'},{event:'push'},{event:undefined},
    {ref:'refs/heads/feature'},{ref:'refs/tags/v1'},
    {repository:'attacker/atto-lang.github.io'},
    {confirmed:'no'},{confirmed:'true'}, {confirmed:undefined}
  ]) assert.throws(()=>verifyApprovedCompiler({...valid,...changes}),/Blocked/);
});
test('tampered, empty, truncated and oversized compiler artifacts block',()=>{
  const altered = Buffer.from(compilerBytes);
  altered[altered.length-1]^=1;
  for(const bytes of [altered,Buffer.alloc(0),Buffer.alloc(3),Buffer.alloc(1024*1024+1)]) {
    assert.throws(()=>verifyApprovedCompiler({...valid,compilerBytes:bytes}),/Blocked/);
  }
});

// Execute the exact shell guard embedded in the production workflow rather
// than duplicating its predicate in a test-only implementation.

