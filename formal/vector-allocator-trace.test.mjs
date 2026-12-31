import assert from 'node:assert/strict';
import fs from 'node:fs';
// Independent finite trace grammar. No inferred allocator events from final counters.
function verify(rows,a,b,mode){
  const held=[a+8,b+16],peer=[a,b];let i=0,live=[0,0],allocs=0,frees=0,failures=0;
  function read(kind,p,n,usage){
    const row=rows[i++];assert.deepEqual(row,[kind,p,n,...usage]);
    if(kind==='A'){assert.equal(live[p],0);live[p]=n;allocs++;}
    if(kind==='B')assert.equal(live[p],n);
    if(kind==='F'){assert.equal(live[p],n);live[p]=0;frees++;}
    if(kind==='X'){assert.equal(live[p],0);failures++;}
    assert(live.every((v,j)=>v+peer[j]<=usage[j]));
  }
  if(mode!==3){
    if(mode===1)read('X',0,8,held);
    else {read('A',0,8,held);if(mode===2)read('X',1,16,held);else read('A',1,16,held);}
    if(mode===0)read('E',0,1,held);
    if(mode!==1){read('B',0,8,held);read('F',0,8,held);}
    if(mode===0){read('B',1,16,held);read('F',1,16,held);}
  }
  if(mode!==0)read('E',0,0,peer);
  read('D',0,0,peer);assert.deepEqual(live,[0,0]);
  // Peer settlement is the only allowed transition from peer usage to zero.
  assert.deepEqual(rows[i++],['S',0,0,0,0]);assert.equal(i,rows.length);
  return {allocs,frees,failures};
}
const lines=fs.readFileSync(process.argv[2],'utf8').trimEnd().split('\n');
const num=s=>{assert(/^(0|[1-9][0-9]*)$/.test(s));const v=Number(s);assert(Number.isSafeInteger(v));return v;};
let cases=0,allocs=0,frees=0,failures=0,negative=0,rows=null,identity;
for(const line of lines){
  const [tag,...tokens]=line.split(' '),v=tokens.map(num);
  if(tag==='C'){assert.equal(rows,null);assert.deepEqual(v,[1+Math.floor(cases/32),1+Math.floor(cases/4)%8,cases%4]);identity=v;rows=[];continue;}
  assert(rows);assert.equal(v.length,4);rows.push([tag,...v]);
  if(tag==='S'){
    const r=verify(rows,...identity);cases++;allocs+=r.allocs;frees+=r.frees;failures+=r.failures;
    const mutations=[x=>x.splice(0,1),x=>x.splice(0,0,[...x[0]]),x=>x[0][3]++,x=>x.at(-1)[4]++,x=>x[0][2]++,x=>{const a=x.findIndex(e=>e[0]==='F');if(a>=0)x[a][3]=identity[0];else x[0][0]='F';}];
    for(const mutate of mutations){const bad=structuredClone(rows);mutate(bad);assert.throws(()=>verify(bad,...identity));negative++;}
    rows=null;
  }
}
assert.equal(rows,null);assert.deepEqual({cases,allocs,frees,failures,negative},{cases:256,allocs:192,frees:192,failures:128,negative:1536});
console.log(`VECTOR_TRACE_PASS cases=${cases} allocs=${allocs} frees=${frees} injected_failures=${failures} negative=${negative}`);
