import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../fixtures/sequence-index-guest-v1/',import.meta.url);
const manifest=readFileSync(new URL('manifest.json',root));
const ledger=JSON.parse(readFileSync(new URL('candidate-receipts.json',root),'utf8'));
test('candidate ledger is scoped and immutable fixture manifest unchanged',()=>{
 assert.equal(createHash('sha1').update('blob '+manifest.length+'\0').update(manifest).digest('hex'),ledger.manifestBlob);
 assert.equal(JSON.parse(manifest).status,'CANDIDATE_SOURCE_NOT_EXECUTED');
 assert.equal(ledger.rows.length,9);
 assert.equal(new Set(ledger.rows.map(r=>r.job)).size,9);
 assert.deepEqual([...new Set(ledger.rows.map(r=>r.backend))].sort(),['cranelift','forge','java','js','llvm','net','rs','wasm']);
 for(const r of ledger.rows){
   assert.equal(r.status,'candidate_execution_pass');
   assert.equal(r.runnerIdentity,'INCOMPLETE_JOB_EVIDENCE');
   for(const k of ['head','tree','fixtureHead','fixtureTree'])assert.match(r[k],/^[a-f0-9]{40}$/);
   assert.ok(Number.isSafeInteger(r.run)&&Number.isSafeInteger(r.job));
   assert.equal(r.closed,r.backend==='java'?24:12);
   assert.equal(r.external,r.backend==='java'?0:r.backend==='llvm'?200:100);
   assert.equal(r.permission,['net','js'].includes(r.backend)?12:0);
 }
 const wasm=ledger.rows.find(r=>r.backend==='wasm'),rs=ledger.rows.find(r=>r.backend==='rs');
 assert.equal(wasm.independentFrontend,false);
 assert.equal(wasm.compilerHead,rs.head);assert.equal(wasm.compilerTree,rs.tree);
 assert.match(wasm.compilerSha256,/^[a-f0-9]{64}$/);
 assert.equal(ledger.rows.reduce((n,r)=>n+r.closed+r.external,0),1020);
 assert.equal(ledger.rows.reduce((n,r)=>n+r.permission,0),24);
});
