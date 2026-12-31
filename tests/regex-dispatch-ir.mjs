// Trusted compiler checkout only. Derive every transition from revalidated
// Program IR. No caller-supplied transition table is admitted.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export async function dispatchPrograms(js){
const moduleAt=name=>import(pathToFileURL(resolve(js,'src',name)));
const {compileToProgramIRV2,compileProgramIRV2}=await moduleAt('program-v2.mjs');
const {regexDispatch}=await moduleAt('regex-dispatch-v1.mjs');
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const examples=JSON.parse(read('../contracts/regex-bang-patterns-v1.json')).cases.find(c=>c.id==='regex-bang-full').examples;
assert.equal(examples.length,14);
const programs=[];
async function lower(source,cases) {
  const ir=compileToProgramIRV2(source);
  const esm=compileProgramIRV2(JSON.parse(JSON.stringify(ir)));
  const ref=await import('data:text/javascript,'+encodeURIComponent(esm));
  assert.equal(ir.functions.length,1);
  const f=ir.functions[0];
  assert.equal(f.name,'classify');
  const dynamic=f.params.length===1;
  assert.equal(f.params.length,dynamic?1:0);
  const m=dynamic?f.body.body:f.body;
  if(dynamic){
    assert.equal(f.body.kind,'stringLocal');
    assert.deepEqual(f.body.init,{kind:'pipeString',segments:['',''],holes:[{type:'int',value:{kind:'param',index:0}}]});
    assert.deepEqual(m.subject,{kind:'stringCapture',slot:f.body.slot});
  }else assert.equal(m.subject.kind,'string');
  assert.equal(m.kind,'match');
  assert.equal(m.subjectType,'string');
  const fallback=m.arms.at(-1).value===null;
  const sources=m.arms.filter(a=>a.value!==null).map(a=>a.value);
  const values=m.arms.map(a=>{
    assert.equal(a.body.kind,'int');
    const v=Number(a.body.value);
    assert(Number.isSafeInteger(v)&&v>=0&&v<=2147483647);
    return v;
  });
  const d=regexDispatch(sources,m.first,fallback,assert.fail);
  // Split the surrogate gap even if the JS interval spans it. Replicate
  // the transition column for the two remaining valid scalar intervals.
  const bounds=[],cols=[];
  for(const [k,lo] of d.cuts.entries()){
    const hi=(d.cuts[k+1]??0x110000)-1;
    for(const [a,b] of [[0,0xd7ff],[0xe000,0x10ffff]]){
      if(lo>b||hi<a)continue;
      bounds.push([Math.max(a,lo),Math.min(b,hi)]);cols.push(k);
    }
  }
  const rows=d.rows.flatMap(row=>cols.map(k=>row[k]));
  const flags=values.map((_,arm)=>d.winners.map(w=>w===arm));
  // Independent finite certificate: every scalar interval covers its
  // intended domain, never straddles a source cut and copies every row.
  let next=0;
  for(const [j,[a,b]] of bounds.entries()){
    assert.equal(a,next);
    assert(a<=b && (b<0xd800 || a>=0xe000) && b<=0x10ffff);
    next=b===0xd7ff?0xe000:b+1;
    const k=d.cuts.findLastIndex(v=>v<=a);
    assert(k>=0 && (k+1===d.cuts.length || b<d.cuts[k+1]));
    for(const [q,row] of d.rows.entries()){
      assert.equal(rows[q*bounds.length+j],row[k]);
      assert(Number.isInteger(row[k])&&row[k]>=0&&row[k]<d.rows.length);
    }
  }
  assert.equal(next,0x110000);
  assert.equal(d.rows.length,d.winners.length);
  for(const [q,w] of d.winners.entries()){
    assert.equal(flags.filter(f=>f[q]).length,1);
    assert.equal(flags.findIndex(f=>f[q]),w);
  }
  for(const [n,expected] of cases){
    assert.equal(ref.classify(...(dynamic?[n]:[])),BigInt(expected));
  }
  programs.push({dynamic,cases,bounds,rows,flags,values,cps:dynamic?[]:Array.from(m.subject.value,c=>c.codePointAt(0))});
}
for(const {source,input,expected} of examples){
  assert.equal(typeof expected,'boolean');
  await lower('const Regex rx = Regex('+JSON.stringify(source)+'); define pub fnc classify(): int { return match<int> '+
    JSON.stringify(input)+' over regex! rx -> 1, _ -> 0 end; }',[[0n,Number(expected)]]);
}
const fixture=read('../fixtures/regex-bang/mixed-array.atto');
const ns=[-(1n<<63n),...Array.from({length:501},(_,i)=>BigInt(i-250)),(1n<<63n)-1n];
await lower(fixture,ns.map(n=>[n,n<0n?7:42]));
await lower(fixture.replace('-[0-9]+','[0-9]{2}').replace('match<int> s','match<int> first s')
  .replace('ps[2] -> 42,\n    p -> 7','p -> 7,\n    ps[2] -> 42'),
  ns.map(n=>[n,n<0n?0:n>=10n&&n<=99n?7:42]));
const count=programs.reduce((s,p)=>s+p.cases.length,0);
assert.equal(count,1020);
return {programs,count};
}
