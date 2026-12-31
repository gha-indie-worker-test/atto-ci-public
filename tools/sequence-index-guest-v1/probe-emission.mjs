// Admission/emit probe for scalar-profile Forge and Cranelift; never substitutes host return for guest stdout.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const [backend,bin] = process.argv.slice(2);
assert.ok(['forge','cranelift'].includes(backend) && bin);
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../fixtures/sequence-index-guest-v1');
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
assert.equal(manifest.cases.length,12);
const counts={};
for(const c of manifest.cases) {
  assert.match(c.id,/^[a-z0-9-]+$/); assert.equal(c.path,c.id+'.atto');
  const input=join(root,c.path), bytes=readFileSync(input);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),c.blob);
  const args=backend==='forge'?['emit-call-asm','x86_64',input]:['emit-object',input];
  const r=spawnSync(resolve(bin),args,{timeout:60000,maxBuffer:4*1024*1024});
  let outcome, evidence={exit:r.status,signal:r.signal};
  if(r.error||r.signal) {outcome='compiler_infrastructure_failure';evidence.error=String(r.error??r.signal);}
  else if(r.status!==0) {
    const diagnostic=r.stderr.toString('utf8').trim().slice(0,4096);
    outcome=!diagnostic||/panicked at|internal compiler error/i.test(diagnostic)||r.stdout.length?'compiler_failure':'compile_rejected';
    evidence.diagnostic=diagnostic;
  } else {
    const valid=backend==='forge'?r.stdout.length>0&&/\.text|\.globl|\.global/.test(r.stdout.toString('utf8')):r.stdout.subarray(0,4).toString('hex')==='7f454c46';
    outcome=valid?'emitted_not_executed':'invalid_artifact';
    evidence.bytes=r.stdout.length; evidence.sha256=createHash('sha256').update(r.stdout).digest('hex');
  }
  counts[outcome]=(counts[outcome]??0)+1;
  console.log(JSON.stringify({backend,id:c.id,outcome,evidence}));
}
console.log(JSON.stringify({backend,profile:'sequence-index-guest-v1',total:12,passed:0,counts}));
process.exitCode=1; // No real guest stdout/error mapping in these scalar profiles.
