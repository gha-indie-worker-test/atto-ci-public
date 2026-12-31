// Source-free finite CFG model: one binding, three nodes, all directed edges,
// including loops and unreachable nodes. No production compiler claims.
import assert from 'node:assert/strict';
const U=1,L=2,N=3;
const operations=['nop','read','move','init'];
function successors(graph,i){return Array.from({length:N},(_,j)=>j).filter(j=>graph&(1<<(N*i+j)));}
// Concrete oracle: explore each (node, live) pair separately.
function concrete(graph,ops,initial){
  const todo=[[0,initial===L]],seen=new Set(),incoming=[0,0,0],errors=[false,false,false];
  for(let k=0;k<todo.length;k++){
    const [i,live]=todo[k],key=i*2+Number(live);
    if(seen.has(key))continue;seen.add(key);incoming[i]|=live?L:U;
    if(!live&&(ops[i]==='move'||ops[i]==='read')){errors[i]=true;continue;}
    const next=ops[i]==='init'?true:ops[i]==='move'?false:live;
    for(const j of successors(graph,i))todo.push([j,next]);
  }
  return {incoming,errors};
}
// Abstract interpreter: monotone union join and worklist iteration to closure.
function abstract(graph,ops,initial,mutant=''){
  const incoming=[initial,0,0],errors=[false,false,false],todo=[0],visited=new Set();
  for(let k=0;k<todo.length;k++){
    const i=todo[k],bits=incoming[i],op=ops[i];
    if(mutant==='single-pass'&&visited.has(i))continue;visited.add(i);
    if(op==='read'||op==='move')errors[i] ||= Boolean(bits&U);
    let out=bits;
    if(op==='init'&&mutant!=='no-reinit')out=bits?L:0;
    if(op==='read')out=bits&L;
    if(op==='move')out=bits&L?(mutant==='no-kill'?L:U):0;
    for(const j of successors(graph,i)){
      const next=mutant==='intersection'&&incoming[j]?(incoming[j]&out):(incoming[j]|out);
      if(next!==incoming[j]){incoming[j]=next;todo.push(j);}
    }
    // Nonmonotone mutants must not cause an unbounded test run.
    if(todo.length>64)return {nonconvergent:true};
  }
  return {incoming,errors};
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const mutants=['single-pass','intersection','no-reinit','no-kill'];
const witnesses={};let cases=0,withErrors=0,withLoop=0;
for(let graph=0;graph<1<<(N*N);graph++)for(let code=0;code<4**N;code++){
  const ops=Array.from({length:N},(_,i)=>operations[(code>>(2*i))&3]);
  for(const initial of [U,L]){
    const expected=concrete(graph,ops,initial),actual=abstract(graph,ops,initial);
    assert.deepEqual(actual,expected,JSON.stringify({graph,ops,initial}));cases++;
    if(expected.errors.some(Boolean))withErrors++;
    if([0,1,2].some(i=>graph&(1<<(N*i+i))))withLoop++;
    for(const mutant of mutants)if(!(mutant in witnesses)){
      const got=abstract(graph,ops,initial,mutant);
      if(!same(got,expected))witnesses[mutant]={graph,ops,initial,expected,got};
    }
  }
}
assert.equal(cases,65536);assert.equal(Object.keys(witnesses).length,mutants.length);
console.log(JSON.stringify({cases,withErrors,withSelfLoop:withLoop,mutants:witnesses,scope:'one binding, three-node CFGs, four operations, two initial states; exact finite reachability only'},null,2));
