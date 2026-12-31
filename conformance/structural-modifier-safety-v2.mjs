// Host-only bounded reference; not compiler or guest evidence.
import assert from 'node:assert/strict';
const modes=['','+','-','!','!+','!-'];
const guards=['witness','identity','generation','layout','field','bounds','visible','lease','actor','epoch'];
const keys=[...guards,'typed','narrowed','mutable','comparable','equal'];
const allow=(s,t,v,omit='')=>guards.every(k=>k===omit||s[k])&&!s.mutable&&(!t||s.typed||s.narrowed)&&(!v||(s.comparable&&s.equal));
let checks=0, mutants=new Set();
for(let b=0;b<2**keys.length;b++){
  const s=Object.fromEntries(keys.map((k,i)=>[k,!!(b&(1<<i))]));
  for(const t of [false,true])for(const v of [false,true]){
    const expected=guards.every(k=>s[k])&&!s.mutable&&(!t||s.typed||s.narrowed)&&(!v||s.comparable&&s.equal);
    assert.equal(allow(s,t,v),expected); checks++;
    if(allow(s,t,v)){assert(guards.every(k=>s[k]));assert(!s.mutable);}
  }
  for(const g of guards)if(allow(s,false,false,g)&&!allow(s,false,false))mutants.add(g);
}
assert.equal(mutants.size,guards.length);
const events=[[],['identity','generation'],['generation','layout'],['epoch'],['lease'],['actor'],['lease'],['visible'],['identity','bounds']];
let traces=0;
for(let i=0;i<events.length;i++)for(let j=0;j<events.length;j++){
  const changed=new Set([...events[i],...events[j]]);
  const s=Object.fromEntries(keys.map(k=>[k,!changed.has(k)]));s.mutable=false;
  assert.equal(allow(s,true,true),i===0&&j===0);traces++;
}
const values=[null,['int',0],['int',1],['bool',false],['Option<int>',null],['string','0']];
const ruleChoices=[null,...values.slice(1).flatMap(value=>[false,true].map(optional=>({value,optional})))];
const names=['x','y','z'];
function* rows(choices){for(const x of choices)for(const y of choices)for(const z of choices)yield new Map([x,y,z].flatMap((v,i)=>v===null?[]:[[names[i],v]]));}
function match(r,a,m){
  if(m.includes('!')&&[...a.keys()].some(k=>!r.has(k)))return false;
  for(const [k,q] of r){
    if(!a.has(k)){if(!q.optional)return false;continue;}
    const v=a.get(k);if(!m.includes('-')&&v[0]!==q.value[0])return false;
    if(m.includes('+')&&v[1]!==q.value[1])return false;
  }return true;
}
function oracle(r,a,m){
  const missing=[...r].some(([k,q])=>!q.optional&&!a.has(k));
  const extra=[...a.keys()].some(k=>!r.has(k));
  const common=[...a].filter(([k])=>r.has(k));
  const typed=common.every(([k,v])=>r.get(k).value[0]===v[0]);
  const equal=common.every(([k,v])=>JSON.stringify(r.get(k).value)===JSON.stringify(v));
  return !missing&&(!m.includes('!')||!extra)&&(m.includes('-')||typed)&&(!m.includes('+')||equal);
}
let rowChecks=0;
for(const r of rows(ruleChoices))for(const a of rows(values))for(const m of modes){assert.equal(match(r,a,m),oracle(r,a,m));rowChecks++;}
console.log(JSON.stringify({guardChecks:checks,omittedGuardMutants:mutants.size,transitionTraces:traces,rowChecks,evidence:'HOST_ONLY'}));

// Bounded transition model with independently maintained historical validity.
function verifyFencedWitnessTraces(){
  const events=['capture','release','reacquire','mutate','reuse','switch','suspend','noop'];
  const fields=['generation','epoch','lease','context'];
  const mutants=['active',...fields];
  const killed=new Map();
  let states=0,reads=0,accepted=0;
  function admits(s,omit){
    return s.witness!==null&&(omit==='active'||s.active)&&fields.every(k=>k===omit||s[k]===s.witness[k]);
  }
  function visit(s,valid,trace,depth){
    states++;
    const oracle=s.witness!==null&&valid;
    const actual=admits(s,'');
    if(actual!==oracle)throw Error('witness mismatch '+trace.join('/'));
    reads++;if(actual)accepted++;
    for(const m of mutants)if(admits(s,m)&&!oracle&&!killed.has(m))killed.set(m,trace.join('/'));
    if(depth===0)return;
    for(const e of events){
      const n={...s};let v=valid;
      switch(e){
        case 'capture':if(s.active){n.witness=Object.fromEntries(fields.map(k=>[k,s[k]]));v=true;}break;
        case 'release':n.active=false;v=false;break;
        case 'reacquire':if(!s.active){n.active=true;n.lease++;v=false;}break;
        case 'mutate':n.epoch++;v=false;break;
        case 'reuse':n.generation++;v=false;break;
        case 'switch':case 'suspend':n.context++;v=false;break;
      }
      visit(n,v,[...trace,e],depth-1);
    }
  }
  visit({generation:0,epoch:0,lease:0,context:0,active:true,witness:null},false,[],5);
  if(killed.size!==mutants.length)throw Error('surviving fence mutant');
  return {states,reads,accepted,mutantsKilled:Object.fromEntries(killed),depth:5,evidence:'HOST_ONLY'};
}
console.log(JSON.stringify(verifyFencedWitnessTraces()));
