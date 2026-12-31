// MODEL_ONLY: finite serialized refinement of a free-index obligation ledger.
// All reachable states at capacities 1..3 and serial ceiling 5. No C++ execution.
import assert from 'node:assert/strict';
const ceiling=5;
const live=s=>s==='handler'||s==='io'||s==='callback';
function initial(cap){return {slots:Array.from({length:cap},()=>({serial:0,stage:'free'})),free:Array.from({length:cap},(_,i)=>cap-1-i),issued:[],next:0,closing:false,retired:false,oracle:[]};}
function clone(s){return structuredClone(s);}
function oracle(s,op,id,foreign,cap){
  const rec=s.oracle[id-1],stage=foreign?'dead':rec??'dead';
  if(op==='close'){s.closing=true;return 'ok';}
  if(op==='retire'){if(!s.closing||s.oracle.some(live))return 'busy';s.retired=true;return 'ok';}
  if(op==='begin'||op==='launch'){
    if(op==='begin'&&s.closing)return 'closing';
    if(op==='launch'&&stage!=='handler')return 'obligation';
    if(s.oracle.filter(live).length===cap)return 'full';
    if(s.oracle.length===ceiling)return 'exhausted';
    s.oracle.push(op==='begin'?'handler':'io');return `ticket:${s.oracle.length}`;
  }
  const expected={complete:'io',callback:'callback',finish:'handler'}[op];
  if(stage!==expected)return 'obligation';
  s.oracle[id-1]={complete:'callback',callback:'handler',finish:'dead'}[op];return 'ok';
}
function candidate(s,op,id,foreign,cap,mutation){
  if(op==='close'){s.closing=true;return 'ok';}
  if(op==='retire'){
    if(!s.closing||(mutation!=='early_retire'&&s.free.length!==cap))return 'busy';s.retired=true;return 'ok';
  }
  const index=s.issued[id-1],slot=s.slots[index];
  const matches=stage=>!!slot&&(mutation==='foreign'||!foreign)&&(mutation==='stale'||slot.serial===id)&&(mutation==='stage'||slot.stage===stage);
  if(op==='begin'||op==='launch'){
    if(op==='begin'&&s.closing)return 'closing';
    if(op==='launch'&&!matches('handler'))return 'obligation';
    if(!s.free.length)return 'full';
    if(s.next===ceiling&&mutation!=='wrap')return 'exhausted';
    s.next=s.next===ceiling?1:s.next+1;
    const n=s.free.pop();s.slots[n]={serial:s.next,stage:op==='begin'?'handler':'io'};
    s.issued[s.next-1]=n;return `ticket:${s.next}`;
  }
  if(!matches({complete:'io',callback:'callback',finish:'handler'}[op]))return 'obligation';
  slot.stage={complete:'callback',callback:'handler',finish:'free'}[op];
  if(op==='finish'){s.free.push(index);if(mutation==='double_free')s.free.push(index);}
  return 'ok';
}
function invariant(s,cap){
  assert.equal(s.next,s.oracle.length);
  assert.equal(s.issued.length,s.next);
  assert.equal(new Set(s.free).size,s.free.length);
  assert(s.free.every(i=>Number.isInteger(i)&&i>=0&&i<cap));
  assert.equal(s.free.length+s.oracle.filter(live).length,cap);
  for(let i=0;i<cap;i++){
    const slot=s.slots[i];assert.equal(s.free.includes(i),slot.stage==='free');
    if(slot.stage!=='free'){assert.equal(s.issued[slot.serial-1],i);assert.equal(s.oracle[slot.serial-1],slot.stage);}
  }
  for(let j=0;j<s.oracle.length;j++)if(live(s.oracle[j])){
    const slot=s.slots[s.issued[j]];assert.equal(slot.serial,j+1);assert.equal(slot.stage,s.oracle[j]);
  }
  if(s.retired){assert(s.closing);assert.equal(s.free.length,cap);}
}
function explore(cap,mutation=null){
  const init=initial(cap),states=[init],seen=new Set([JSON.stringify(init)]);let transitions=0;
  for(let cursor=0;cursor<states.length;cursor++){
    const state=states[cursor],ops=[['begin',0,false],['close',0,false],['retire',0,false]];
    for(let id=1;id<=Math.max(1,state.next);id++)for(const op of ['launch','complete','callback','finish'])for(const foreign of [false,true])ops.push([op,id,foreign]);
    for(const [op,id,foreign] of ops){
      transitions++;
      const actual=clone(state),spec=clone(state);
      const a=candidate(actual,op,id,foreign,cap,mutation),b=oracle(spec,op,id,foreign,cap);
      try{
        assert.equal(a,b);assert.equal(actual.closing,spec.closing);assert.equal(actual.retired,spec.retired);
        actual.oracle=spec.oracle;invariant(actual,cap);
      }catch(e){return {states:states.length,transitions,witness:{op,id,foreign,state,actual:a,expected:b,reason:e.message}};}
      const key=JSON.stringify(actual);if(!seen.has(key)){seen.add(key);states.push(actual);}
    }
  }
  return {states:states.length,transitions,witness:null};
}
const results=[1,2,3].map(cap=>({cap,...explore(cap)}));
for(const r of results)assert.equal(r.witness,null);
const mutations=['foreign','stale','stage','double_free','wrap','early_retire'];
const witnesses=mutations.map(m=>{for(const cap of [1,2,3]){const r=explore(cap,m);if(r.witness)return {mutation:m,cap,op:r.witness.op,reason:r.witness.reason};}throw new Error('undetected mutation '+m);});
console.log(JSON.stringify({modelOnly:true,serialCeiling:ceiling,capacities:results.map(({cap,states,transitions})=>({cap,states,transitions})),states:results.reduce((n,r)=>n+r.states,0),transitions:results.reduce((n,r)=>n+r.transitions,0),mutations:witnesses}));
