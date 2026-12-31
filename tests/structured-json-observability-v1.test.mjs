import test from 'node:test';
import assert from 'node:assert/strict';
import {parseObservabilityChunk as parse} from '../src/structured-json-observability-v1.mjs';
const base={schema:'atto.observability.v1',kind:'error',runtime_id:'runtime-1',boot_id:'boot-1',
  build_id:'a'.repeat(64),code_generation_id:'1',seq:'42',trace_id:'1'.repeat(32),span_id:'2'.repeat(16),
  routine_id:null,site_id:null,actor_id:'actor-1',actor_generation:'3'};
const err={...base,code:'ATTO-R-ACTOR-PANIC',severity:'error',message:'Actor failed.',frames:[],frames_complete:false};
const start={...base,kind:'span_start',name:'receive',parent_span_id:null,links:[]};
const end={...start,kind:'span_end',seq:'43',outcome:'error'};
const wire=(...rows)=>Buffer.from(rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
test('errors, spans and loss use JSONL and never imply full trace completeness',()=>{
  assert.deepEqual(parse(wire(err)).records,[err]);
  assert.equal(parse(wire(start,end)).observedLoss,false);
  assert.equal(parse(wire(start,{...end,seq:'44'})).observedLoss,true);
  assert.equal(parse(wire({...base,kind:'loss',dropped:'1'})).observedLoss,true);
  assert.equal(parse(wire(start,end)).complete,false);
  assert.equal(parse(wire({...err,seq:'18446744073709551615'})).records.length,1);
});
for(const [name,change] of Object.entries({
  unknownField:{payload:'secret'},version:{schema:'atto.observability.v2'},zeroTrace:{trace_id:'0'.repeat(32)},
  staticAsTrace:{trace_id:'rid_'+'a'.repeat(32)},missingSpan:{span_id:null},wrongSite:{site_id:'1'.repeat(32)},
  absentActorGeneration:{actor_generation:null},zeroGeneration:{actor_generation:'0'},numericSequence:{seq:42},
  overflow:{seq:'18446744073709551616'},leadingZero:{seq:'042'},badBuild:{build_id:'abc'},
  unsafeMessage:{message:'oops\x1b[31m'},newlineMessage:{message:'oops\ninjected'},
  unpairedSurrogate:{message:'\ud800'},longMessage:{message:'é'.repeat(2049)},tooManyFrames:{frames:Array(33).fill({})},
  unknownError:{code:'ATTO-R-UNKNOWN'},rawStack:{frames:[{address:'0x123'}]},wrongSeverity:{severity:'warning'}
}))test('reject '+name,()=>assert.throws(()=>parse(wire({...err,...change}))));
test('strict raw framing and duplicate-key rejection, including escaped and nested keys',()=>{
  const valid=JSON.stringify(err);
  for(const invalid of [
    valid, '\ufeff'+valid+'\n', valid+'\r\n', valid+'\n\n',
    valid.replace('"seq":"42"','"seq":"42","seq":"43"')+'\n',
    valid.replace('"seq":"42"','"seq":"42","s\\u0065q":"43"')+'\n',
    valid.replace('"frames":[]','"frames":[{"routine_id":null,"routine_id":null}]')+'\n',
    valid.replace('"frames":[]','"frames":'+'['.repeat(20)+'0'+']'.repeat(20))+'\n'
  ])assert.throws(()=>parse(Buffer.from(invalid)));
  assert.throws(()=>parse(Buffer.from([0xff,10])));
  assert.throws(()=>parse(wire(...Array(257).fill(err))));
});
test('stream order is scoped to runtime and boot; no replay or wrap',()=>{
  assert.throws(()=>parse(wire(err,err)));
  assert.throws(()=>parse(wire(err,{...err,seq:'41'})));
  assert.equal(parse(wire(err,{...err,boot_id:'boot-2',seq:'0'})).observedLoss,false);
  assert.throws(()=>parse(wire({...start,parent_span_id:start.span_id})));
  assert.throws(()=>parse(wire({...start,links:[{trace_id:'0'.repeat(32),span_id:'2'.repeat(16)}]})));
});

test('event kind is a string, not a coercible array',()=>assert.throws(()=>parse(wire({...start,kind:['span_start']}))));

test('bounded sequence refinement: all length-three histories across two boot scopes',()=>{
  const events=[];
  for(const boot_id of ['boot-1','boot-2'])
    for(const seq of ['0','1','2'])
      for(const kind of ['error','loss'])
        events.push(kind==='error'?{...err,boot_id,seq}:{...base,boot_id,seq,kind,dropped:'1'});
  let checked=0, accepted=0, rejected=0, loss=0;
  for(const a of events)for(const b of events)for(const c of events){
    const history=[a,b,c];
    const groups=['boot-1','boot-2'].map(id=>history.filter(e=>e.boot_id===id).map(e=>Number(e.seq)));
    const valid=groups.every(g=>g.slice(1).every((s,i)=>s>g[i]));
    const hasLoss=history.some(e=>e.kind==='loss')||groups.some(g=>g.slice(1).some((s,i)=>s-g[i]>1));
    if(!valid){assert.throws(()=>parse(wire(...history)));rejected++;}
    else{
      const result=parse(wire(...history));
      assert.equal(result.observedLoss,hasLoss);
      assert.equal(result.complete,false);
      accepted++;loss+=Number(hasLoss);
    }
    checked++;
  }
  assert.equal(checked,1728);
  assert.equal(accepted+rejected,checked);
  assert.ok(accepted>0&&rejected>0&&loss>0&&loss<accepted);
});
