import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {vectors,check} from '../bin/actor-lifecycle.mjs';

test('all eight operations have positive, negative and exact output cases',()=>{
  const rows=vectors();
  assert.equal(rows.length,273);
  assert.equal(rows.filter(x=>x.expected).length,80);
  assert.equal(new Set(rows.filter(x=>x.expected).map(x=>x.expected[1])).size,8);
  assert.deepEqual(rows.find(x=>x.source==='migrate! actor, destination;').expected,
    [null,'migrate','actor','destination']);
});

test('bad adapters cannot pass by accepting everything, rejecting everything or crashing',async t=>{
  for(const [body,n] of [
    ["return {binding:null,operation:'resume',operand:'actor',destination:null}",264],
    ["throw new CompileError()",80],
    ["throw new TypeError('unexpected')",null]
  ]) {
    const root=mkdtempSync(join(tmpdir(),'lifecycle-test-'));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    writeFileSync(join(root,'compiler.mjs'),
      'export class CompileError extends Error {}\nexport function inspectActorLifecycle(){'+body+'}');
    if (n===null) await assert.rejects(check('js',root),TypeError);
    else assert.equal((await check('js',root)).failures.length,n);
  }
});
