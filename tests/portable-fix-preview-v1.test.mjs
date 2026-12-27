import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {previewPortableFix as preview} from '../src/portable-fix-preview-v1.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const file='src/main.atto';
const edit=(startByte,endByte,replacement)=>({span:{file,startByte,endByte},replacement});
const request=(source,edits)=>({source,file,expectedSourceSha256:sha(source),fix:{title:'Proposed correction',applicability:'machine-applicable',edits}});
test('preview preserves Unicode and CRLF and never grants edit authority',()=>{
  const r=preview(request('é😀\r\nmissing',[edit(8,15,'value')]));
  assert.equal(r.proposedSource,'é😀\r\nvalue');
  assert.equal(r.proposedSha256,sha(r.proposedSource));
  assert.equal(r.canApply,false);assert.equal(r.verifiedApplicability,false);
  assert.equal(r.requiresCompilerRecheck,true);assert.equal(r.requiresFreshSourceCheck,true);
});
test('reject stale, invalid, overlapping, ambiguous and no-op edits',()=>{
  const source='é😀\r\nmissing';
  for(const edits of [[edit(1,2,'x')],[edit(3,6,'x')],[edit(7,8,'x')],
    [edit(8,16,'x')],[edit(9,8,'x')],[edit(8,12,'x'),edit(11,15,'y')],
    [edit(8,8,'x'),edit(8,8,'y')],[edit(8,15,'missing')],[edit(8,15,'\ud800')],
    [edit(8,15,'\0')],[{...edit(8,15,'x'),span:{file:'other.atto',startByte:8,endByte:15}}]]) {
    assert.throws(()=>preview(request(source,edits)));
  }
  assert.throws(()=>preview({...request(source,[edit(8,15,'x')]),expectedSourceSha256:sha('stale')}),/STALE_SOURCE/);
  assert.throws(()=>preview(request('a',[edit(1,1,'x'.repeat(65536))])),/RESULT_BUDGET/);
  assert.throws(()=>preview(request('ab',[edit(0,1,'x'.repeat(40000)),edit(1,2,'y'.repeat(40000))])),/EDIT_BUDGET/);
});
test('bounded independent two-edit oracle and order invariance',()=>{
  const s='abcdef';let cases=0,accepted=0;
  for(let a=0;a<=s.length;a++)for(let b=a;b<=s.length;b++)
  for(let c=0;c<=s.length;c++)for(let d=c;d<=s.length;d++) {
    const edits=[edit(a,b,'X'),edit(c,d,'Y')];
    const valid=a!==c&&(b<=c||d<=a);
    if(!valid)assert.throws(()=>preview(request(s,edits)));
    else {
      // Independent descending-coordinate replacement avoids offset shifts.
      let want=s;
      for(const e of edits.slice().sort((x,y)=>y.span.startByte-x.span.startByte))
        want=want.slice(0,e.span.startByte)+e.replacement+want.slice(e.span.endByte);
      assert.equal(preview(request(s,edits)).proposedSource,want);
      assert.equal(preview(request(s,edits.slice().reverse())).proposedSource,want);
      accepted++;
    }
    cases++;
  }
  assert.equal(cases,784);assert.equal(accepted,364);
});

test('canonical integer coordinates and exact size boundaries',()=>{
  for(const [a,b] of [[-0,1],[0,-0],[NaN,1],[0,Infinity],[0,1.5],[0,Number.MAX_SAFE_INTEGER+1]])
    assert.throws(()=>preview(request('ab',[edit(a,b,'x')])),/INVALID_SPAN/);
  assert.equal(preview(request('a',[edit(0,1,'x'.repeat(65536))])).proposedSource.length,65536);
  assert.equal(preview(request('a'.repeat(65536),[edit(0,65536,'x')])).proposedSource,'x');
  assert.throws(()=>preview(request('a'.repeat(65537),[edit(0,1,'x')])),/INVALID_TEXT/);
});
