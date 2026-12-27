import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runGuest,verifyReceipt} from '../bin/stdio-dual-endpoint-guest.mjs';
test('exact target source and independent byte expectations',()=>{
 const root=new URL('../fixtures/stdio-dual-endpoint/v1/',import.meta.url);
 const b=readFileSync(new URL('main.atto',root));
 const blob=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 assert.equal(blob,'3f7e1c231231c4d85d1d22aace2e06743261e80b');
 const m=JSON.parse(readFileSync(new URL('manifest.json',root)));
 assert.deepEqual(m.cases,[{path:'main.atto',git_blob_sha1:blob,exit_code:1,stdout_hex:'48656c6c6f0a',stderr_hex:'446961676e6f737469630a'}]);
 assert.equal(m.status,'TARGET_NOT_QUALIFIED');
});
test('actual subprocess oracle, synthetic controls only',()=>{
 const result=runGuest(process.execPath,['-e','process.stdout.write("Hello\\n");process.stderr.write("Diagnostic\\n");process.exitCode=1']);
 assert.equal(result.status,'BEHAVIOR_MATCH_ONLY');
 assert.equal(result.compiler_provenance,'NOT_VERIFIED');
});
test('reject swapped, lost, duplicated, extra bytes, wrong exit, signal and spawn error',()=>{
 const r={error:undefined,signal:null,status:1,stdout:Buffer.from('Hello\n'),stderr:Buffer.from('Diagnostic\n')};
 verifyReceipt(r);
 for(const mutation of [{stdout:r.stderr,stderr:r.stdout},{stdout:Buffer.alloc(0)},{stderr:Buffer.alloc(0)},{stderr:Buffer.concat([r.stderr,r.stderr])},{stdout:Buffer.from('Hello\r\n')},{stderr:Buffer.from('Diagnostic\nextra')},{status:0},{status:74},{signal:'SIGTERM'},{error:new Error('spawn failed')}])
   assert.throws(()=>verifyReceipt({...r,...mutation}));
});
