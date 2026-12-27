// Trusted executable acceptance probe; does not attest compiler provenance.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
export function verifyReceipt(r) {
  assert.ifError(r.error);
  assert.equal(r.signal,null,'unexpected signal');
  assert.equal(r.status,1,'guest exit code');
  assert.equal(r.stdout.toString('hex'),'48656c6c6f0a','stdout bytes');
  assert.equal(r.stderr.toString('hex'),'446961676e6f737469630a','stderr bytes');
}
export function runGuest(command,args=[]) {
  const r=spawnSync(command,args,{timeout:10000,maxBuffer:65536,encoding:null,windowsHide:true});
  verifyReceipt(r);
  return {status:'BEHAVIOR_MATCH_ONLY',guest_executions:1,exit_code:r.status,stdout_hex:r.stdout.toString('hex'),stderr_hex:r.stderr.toString('hex'),compiler_provenance:'NOT_VERIFIED',parking:'NOT_OBSERVED'};
}
if(import.meta.url===new URL(process.argv[1]??'', 'file:'+process.cwd()+'/').href) {
  const [command,...args]=process.argv.slice(2);
  assert.ok(command,'supply trusted compiled guest executable');
  console.log(JSON.stringify(runGuest(command,args)));
}
