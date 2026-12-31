import assert from 'node:assert/strict';
// Bounded abstract model, not a compiler refinement or runtime proof.
// All supplied values are distinct owned tokens; defaults are pure scalar values.
// A reusable binding retains ownership through ordinary call failures.
function machine(n,order,fail,arity,callFail,mutation='') {
  const events=[], owned=[], slots=Array(n).fill(null), argv=Array.from({length:arity},(_,i)=>`arg${i}`);
  const receiver='receiver:original';
  const cleanup=()=>{for(const k of mutation==='forward-drop'?owned:owned.slice().reverse())events.push(`drop:${k}`);owned.length=0;};
  for(let i=0;i<order.length;i++) {
    const k=order[i]; events.push(`bind:${k}`);
    if(i===fail) {events.push(`bind-failure:${k}`); if(mutation==='early-arg')events.push('arg:0:0');cleanup();return {events,results:[],owned:owned.length};}
    owned.push(k);slots[mutation==='wrong-slot'?i:k]=`owned:${k}`;
  }
  for(let k=0;k<n;k++)if(!order.includes(k)){events.push(`default:${k}`);slots[k]=`default:${k}`;}
  const results=[];
  for(let call=0;call<2;call++) {
    if(mutation==='recapture'&&call===1)events.push(`bind:${order[0]}`);
    let failed=false;
    for(let i=0;i<arity;i++) {events.push(`arg:${call}:${i}`);if(call===0&&i===callFail){events.push(`arg-failure:${call}:${i}`);failed=true;break;}}
    if(failed){if(mutation==='drop-on-arg-failure')cleanup();continue;}
    events.push(`invoke:${call}`);
    results.push({call,receiver:mutation==='receiver-swap'?'receiver:other':receiver,metadata:slots.slice(),args:mutation==='prepend'?['metadata',...argv]:argv.slice()});
  }
  cleanup();return {events,results,owned:owned.length};
}
function oracle(n,order,fail,arity,callFail) {
  const end=fail<0?order.length:fail+1;
  const prefix=order.slice(0,end).map(k=>`bind:${k}`);
  if(fail>=0)return {events:[...prefix,`bind-failure:${order[fail]}`,...order.slice(0,fail).reverse().map(k=>`drop:${k}`)],results:[],owned:0};
  const omitted=Array.from({length:n},(_,k)=>k).filter(k=>!order.includes(k));
  const metadata=Array.from({length:n},(_,k)=>`${order.includes(k)?'owned':'default'}:${k}`);
  const argEvents=(c,count)=>Array.from({length:count},(_,i)=>`arg:${c}:${i}`);
  const result=c=>({call:c,receiver:'receiver:original',metadata:[...metadata],args:Array.from({length:arity},(_,i)=>`arg${i}`)});
  const first=callFail<0?[...argEvents(0,arity),'invoke:0']:[...argEvents(0,callFail+1),`arg-failure:0:${callFail}`];
  return {events:[...prefix,...omitted.map(k=>`default:${k}`),...first,...argEvents(1,arity),'invoke:1',...order.slice().reverse().map(k=>`drop:${k}`)],results:callFail<0?[result(0),result(1)]:[result(1)],owned:0};
}
function* orders(n,prefix=[]) {
  yield prefix;
  for(let j=0;j<n;j++)if(!prefix.includes(j))yield* orders(n,[...prefix,j]);
}
let cases=0,bindFailures=0,callFailures=0,success=0,ordersChecked=0;
for(let n=1;n<=5;n++)for(const order of orders(n)) {
  ordersChecked++;
  for(let fail=-1;fail<order.length;fail++)for(let arity=0;arity<=4;arity++)for(let callFail=-1;callFail<arity;callFail++) {
    const input=[n,order,fail,arity,callFail];
    assert.deepEqual(machine(...input),oracle(...input),JSON.stringify(input));
    cases++;if(fail>=0)bindFailures++;else if(callFail>=0)callFailures++;else success++;
  }
}
// Independent sensitivity witnesses. A mutant must disagree with the oracle.
const controls=[['forward-drop',[3,[2,0,1],-1,2,-1]],['early-arg',[3,[2,0,1],1,2,-1]],['wrong-slot',[3,[2,0,1],-1,1,-1]],['recapture',[3,[2,0,1],-1,1,-1]],['drop-on-arg-failure',[3,[2,0,1],-1,2,0]],['receiver-swap',[3,[2,0,1],-1,0,-1]],['prepend',[3,[2,0,1],-1,0,-1]]];
for(const [mutation,args] of controls)assert.notDeepEqual(machine(...args,mutation),oracle(...args),mutation);
assert.equal(ordersChecked,414); // sum of all ordered subsets for n=1..5
assert.equal(cases,bindFailures+callFailures+success);
console.log(JSON.stringify({ordersChecked,cases,bindFailures,callFailures,success,mutantsRejected:controls.length}));
