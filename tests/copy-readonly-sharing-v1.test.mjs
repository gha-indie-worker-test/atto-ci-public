import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const m=JSON.parse(readFileSync('contracts/copy-readonly-sharing-v1.json','utf8'));
const files=new Map(m.fixtures.map(f=>[f.id,f]));
const source=f=>readFileSync(f.path,'utf8');
test('all eleven compiler repositories, no premature certification',()=>{
  assert.equal(m.backend_count,11);
  assert.deepEqual(m.backends.map(b=>b.repo.split('.').at(-1)).sort(),['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm']);
  assert.equal(m.full_parity,false);
  for(const b of m.backends){assert.equal(b.guest_status,'NOT_EXECUTED');assert.equal(b.receipt,null);}
});
test('exact fixture registry and matched rejection controls',()=>{
  assert.equal(files.size,m.fixtures.length);
  assert.deepEqual(m.fixtures.map(f=>f.path.split('/').at(-1)).sort(),readdirSync('fixtures/copy-readonly-sharing-v1').sort());
  for(const f of m.fixtures){
    assert.equal(f.status,'NOT_EXECUTED');
    const s=source(f);
    assert.match(s,/copy! a;/);
    if(!f.expect.compile_reject){assert.ok(Number.isSafeInteger(f.expect.main_result));assert.match(s,/pub fnc main\(\): int/);assert.doesNotMatch(s,/stdio\./);continue;}
    const p=files.get(f.paired_positive);
    assert.ok(p&&Object.hasOwn(p.expect,'main_result'));
    const a=s.split('\n'),b=source(p).split('\n');
    assert.equal(a.length,b.length);
    assert.deepEqual(a.flatMap((line,i)=>line!==b[i]?[i+1]:[]),[f.diagnostic_line]);
    assert.equal(a[f.diagnostic_line-1].trim(),f.forbidden_statement);
    assert.match(f.expect.compile_reject,/^E_COPY_READONLY(?:_SLOT)?$/);
  }
});

test('separate replacement from loan recovery and cover additions symmetrically',()=>{
  for(const [id,owner,other] of [['replace-copy','b','a'],['replace-original','a','b']]){
    const s=source(files.get(id));
    assert.ok(s.includes(owner+'.scores = new Scores();'));
    assert.ok(s.includes(owner+'.scores.n = 22;'));
    assert.ok(!s.includes(other+'.scores.n ='));
    assert.equal(files.get(id).expect.main_result,42);
  }
  const fresh=source(files.get('fresh-map-entries'));
  for(const [root,key,foreign] of [['a','left','right'],['b','right','left']]){
    assert.equal(fresh.split(root+'["'+key+'"] =').length-1,2);
    assert.ok(fresh.includes(root+'.get("'+foreign+'").is_some()'));
    const reject=files.get('reject-shared-map-insert-'+root);
    assert.equal(reject.paired_positive,'shared-map-control');
    assert.equal(reject.forbidden_statement,root+'.scores["new"] = 99;');
  }
});

// Backend-independent bounded reference model, not compiler execution evidence.
// Three roots, one two-edge path per root, binary scalar values, writable slots,
// no cycles, fixed slots, external aliases, or live borrows. Drop represents
// a proven lexical release. Renumber reachable identities to explore a finite
// quotient without treating allocation IDs as semantic values. The oracle
// checks raw identity/noninterference before canonicalization.
function checkCopyGraphModel() {
  const check=(ok,message)=>{if(!ok)throw new Error(message)};
  const initial={roots:[{mid:0,own:0},null,null],mids:[0],leaves:[0]};
  const copy=s=>JSON.parse(JSON.stringify(s));
  function canonical(s){
    const mids=[],leaves=[],midMap=new Map(),leafMap=new Map();
    const roots=s.roots.map(r=>{
      if(!r)return null;
      if(!midMap.has(r.mid)){
        const oldLeaf=s.mids[r.mid];
        if(!leafMap.has(oldLeaf)){leafMap.set(oldLeaf,leaves.length);leaves.push(s.leaves[oldLeaf]);}
        midMap.set(r.mid,mids.length);mids.push(leafMap.get(oldLeaf));
      }
      return {mid:midMap.get(r.mid),own:r.own};
    });
    return {roots,mids,leaves};
  }
  const actions=[];
  for(let i=0;i<3;i++){
    for(const op of ["drop","detach","replaceLeaf","writeLeaf","writeRoot"])actions.push([op,i]);
    for(let j=0;j<3;j++)if(i!==j)for(const op of ["shallow","deep"])actions.push([op,i,j]);
  }
  function access(s,i){const r=s.roots[i];return r?{mid:r.mid,leaf:s.mids[r.mid],own:r.own,value:s.leaves[s.mids[r.mid]]}:null;}
  function step(s,[op,i,j],mutant=""){
    const r=s.roots[i];if(!r)return null;
    if((op==="shallow"||op==="deep")&&s.roots[j])return null;
    const mid=r.mid,leaf=s.mids[mid];
    const midOwners=s.roots.filter(x=>x&&x.mid===mid).length;
    const leafOwners=s.roots.filter(x=>x&&s.mids[x.mid]===leaf).length;
    if(op==="replaceLeaf"&&midOwners!==1&&mutant!=="shared-mid-write")return null;
    if(op==="writeLeaf"&&leafOwners!==1&&mutant!=="shared-leaf-write")return null;
    const t=copy(s);
    function fresh(value){const l=t.leaves.length;t.leaves.push(value);const m=t.mids.length;t.mids.push(l);return m;}
    switch(op){
      case "drop":t.roots[i]=null;break;
      case "shallow":t.roots[j]={...r};break;
      case "deep":t.roots[j]={mid:mutant==="deep-alias"?mid:fresh(t.leaves[leaf]),own:r.own};break;
      case "detach":t.roots[i].mid=fresh(0);break;
      case "replaceLeaf":t.mids[mid]=t.leaves.length;t.leaves.push(0);break;
      case "writeLeaf":t.leaves[leaf]=1-t.leaves[leaf];break;
      case "writeRoot":t.roots[i].own=1-r.own;break;
      default:throw Error("unknown operation");
    }
    return t;
  }
  function verify(s,a,t){
    const [op,i,j]=a,old=access(s,i);
    const peers=s.roots.map((_,k)=>k).filter(k=>k!==i&&s.roots[k]);
    const sharedMid=old&&peers.some(k=>access(s,k).mid===old.mid);
    const sharedLeaf=old&&peers.some(k=>access(s,k).leaf===old.leaf);
    const allowed=!!old&&(!["shallow","deep"].includes(op)||!s.roots[j])&&
      (op!=="replaceLeaf"||!sharedMid)&&(op!=="writeLeaf"||!sharedLeaf);
    check(!!t===allowed,`admission ${op} ${i}`);
    if(!t)return;
    for(const k of peers){
      const before=access(s,k),after=access(t,k);
      check(JSON.stringify(before)===JSON.stringify(after),`peer changed: ${op} ${i} ${k}`);
    }
    const after=access(t,i);
    if(op==="shallow"||op==="deep"){
      check(JSON.stringify(old)===JSON.stringify(after),"copy changed source");
      const dst=access(t,j);
      check(dst.own===old.own&&dst.value===old.value,"copy changed values");
      check(op==="shallow"?dst.mid===old.mid&&dst.leaf===old.leaf:dst.mid!==old.mid&&dst.leaf!==old.leaf,"copy identity");
      if(op==="deep")for(const k of [i,...peers]){
        const x=access(s,k);check(dst.mid!==x.mid&&dst.leaf!==x.leaf,"deep graph intersects prior roots");
      }
    }
    if(op==="detach")check(after.mid!==old.mid&&after.leaf!==old.leaf&&after.own===old.own&&after.value===0,"detach");
    if(op==="replaceLeaf")check(after.mid===old.mid&&after.leaf!==old.leaf&&after.own===old.own&&after.value===0,"replace leaf");
    if(op==="writeLeaf")check(after.value===1-old.value&&after.mid===old.mid&&after.leaf===old.leaf&&after.own===old.own,"leaf mutation");
    if(op==="writeRoot")check(after.own===1-old.own&&after.mid===old.mid&&after.leaf===old.leaf&&after.value===old.value,"root mutation");
    if(op==="drop")check(after===null,"drop");
  }
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);
  let accepted=0,denied=0;
  const killed=new Set();
  for(let k=0;k<queue.length;k++){
    const s=queue[k];
    for(const a of actions){
      const t=step(s,a);
      verify(s,a,t);
      if(!t)denied++;else{
        accepted++;
        const n=canonical(t),key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);queue.push(n);}
      }
      for(const mutant of ["shared-mid-write","shared-leaf-write","deep-alias"]){
        if(killed.has(mutant))continue;
        try{verify(s,a,step(s,a,mutant));}catch(e){killed.add(mutant);}
      }
    }
  }
  check(killed.size===3,"oracle did not detect every intentionally incorrect model");
  return {states:queue.length,accepted,denied,mutants:killed.size};
}

test('bounded copy graph ownership and mutation-sensitive invariants',()=>{
  assert.deepEqual(checkCopyGraphModel(),{"states":261,"accepted":3180,"denied":3867,"mutants":3});
});

// Complement the graph model with explicit live loan and holder identities.
// This is a candidate conservative projection of atomic ownership transfer,
// not a proof of actor mailbox scheduling, loan epochs or compiled guests.
function checkLoanTransferModel() {
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  // One mutable descendant, five named root/reader slots, two domains.
  // Transfer is atomic and conservative: unique, unloaned ownership only.
  // Read releases are slot-identity based; no ticket generations or mailbox.
  const N=5, bit=i=>1<<i, has=(mask,i)=>Boolean(mask&bit(i));
  const count=mask=>{let n=0;for(let i=0;i<N;i++)n+=Number(has(mask,i));return n;};
  const actions=[];
  for(let d=0;d<2;d++){
    for(let i=0;i<N;i++){
      for(const op of ["drop","exclusive","endExclusive","write","writeExclusive","endRead","transfer"])actions.push([op,d,i]);
      for(let j=0;j<N;j++){
        actions.push(["read",d,i,j]);
        if(i!==j)for(const op of ["shallow","move"])actions.push([op,d,i,j]);
      }
    }
  }
  // State: holders mask, live reader mask, exclusive holder (-1 = none),
  // actor domain, scalar value. Reader slots represent live lexical loans.
  const start=[1,0,-1,0,0], key=s=>s.join(",");
  function step(s,[op,d,i,j],mutant=""){
    let [h,r,x,domain,v]=s;
    if(d!==domain&&mutant!=="wrong-domain")return null;
    const owner=has(h,i),free=x===-1,unique=h===bit(i);
    switch(op){
      case "shallow":if(!owner||has(h,j)||!free)return null;h|=bit(j);break;
      case "drop":if(!owner||!free)return null;h&=~bit(i);break;
      case "read":if(!owner||has(r,j)||!free)return null;r|=bit(j);break;
      case "endRead":if(!has(r,i))return null;r&=~bit(i);break;
      case "exclusive":if(!unique||r!==0||!free)return null;x=i;break;
      case "endExclusive":if(x!==i)return null;x=-1;break;
      case "write":if(!unique||(r!==0&&mutant!=="ignore-readers")||!free)return null;v^=1;break;
      case "writeExclusive":if(x!==i)return null;v^=1;break;
      case "move":if(!unique||has(h,j)||r!==0||!free)return null;h=bit(j);break;
      case "transfer":if(!owner||(!unique&&mutant!=="shared-transfer")||r!==0||(!free&&mutant!=="exclusive-transfer"))return null;domain=1-domain;break;
      default:throw Error("unknown operation");
    }
    return [h,r,x,domain,v];
  }
  function verify(s,a,t){
    const [h,r,x,d,v]=s,[op,caller,i,j]=a;
    const root=has(h,i),empty=x===-1,unloaned=r===0&&empty,sole=root&&count(h)===1;
    let admissible=false;
    if(caller===d){
      switch(op){
        case "shallow":admissible=root&&empty&&!has(h,j);break;
        case "drop":admissible=root&&empty;break;
        case "read":admissible=root&&empty&&!has(r,j);break;
        case "endRead":admissible=has(r,i);break;
        case "exclusive":case "write":case "transfer":admissible=sole&&unloaned;break;
        case "endExclusive":case "writeExclusive":admissible=x===i;break;
        case "move":admissible=sole&&unloaned&&!has(h,j);break;
      }
    }
    assert(Boolean(t)===admissible,"admission "+op);
    if(!t)return;
    const [nh,nr,nx,nd,nv]=t;
    assert(nx===-1||(count(nh)===1&&has(nh,nx)&&nr===0),"exclusive invariant");
    assert(nd===d||op==="transfer","unrelated domain change");
    assert(nv===v||op==="write"||op==="writeExclusive","unrelated byte change");
    assert(nv===(["write","writeExclusive"].includes(op)?1-v:v),"value preservation");
    assert(nd===(op==="transfer"?1-d:d),"domain transition");
    assert(nh===(op==="shallow"?h+bit(j):op==="drop"?h-bit(i):op==="move"?bit(j):h),"holder conservation");
    assert(nr===(op==="read"?r+bit(j):op==="endRead"?r-bit(i):r),"reader conservation");
    assert(nx===(op==="exclusive"?i:op==="endExclusive"?-1:x),"exclusive conservation");
    if(op==="transfer")assert(count(nh)===1&&nr===0&&nx===-1,"transfer retained foreign authority");
    if(op==="write")assert(count(h)===1&&r===0&&x===-1,"plain write under loan");
  }
  const queue=[start],seen=new Set([key(start)]),killed=new Set();
  const mutants=["wrong-domain","ignore-readers","shared-transfer","exclusive-transfer"];
  let accepted=0,denied=0;
  for(let k=0;k<queue.length;k++){
    const s=queue[k];
    for(const a of actions){
      const t=step(s,a);verify(s,a,t);
      if(!t)denied++;else{
        accepted++;
        const id=key(t);if(!seen.has(id)){seen.add(id);queue.push(t);}
      }
      for(const m of mutants){
        if(killed.has(m))continue;
        try{verify(s,a,step(s,a,m));}catch(e){if(!e.message.startsWith("admission "))throw e;killed.add(m);}
      }
    }
  }
  assert(killed.size===mutants.length,"mutation coverage");
  return {states:seen.size,accepted,denied,mutants:killed.size};
}

test('bounded lexical loan and cross-domain ownership authority',()=>{
  assert.deepEqual(checkLoanTransferModel(),{"states":4116,"accepted":66740,"denied":756460,"mutants":4});
});

// Exhaustive bounded reference deep-copy graph isomorphism: three nodes,
// two ordered optional edges per node, every root. Includes self cycles,
// mutual cycles and repeated reachability. This does not execute any compiler
// or prove arbitrary graph size, allocation failure or concurrent copying.
function verifyCyclicCopyModel(){
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  const N=3, choices=N+1, graphs=choices**(N*2);
  let cases=0,visited=0,cycles=0,aliased=0;
  const killed=new Set();
  function clone(nodes,root,mutant=""){
    const out=[],memo=new Map(),pending=[];
    function allocate(i){
      if(i===-1)return -1;
      if(memo.has(i))return mutant==="forget-alias"?-1:memo.get(i);
      const j=out.length;memo.set(i,j);
      out.push({value:nodes[i].value,edges:[]});pending.push([i,j]);return j;
    }
    const r=allocate(root);
    for(let k=0;k<pending.length;k++){
      const [i,j]=pending[k];
      out[j].edges=nodes[i].edges.map(e=>allocate(e));
    }
    if(mutant==="reuse-root")out[r]=nodes[root];
    if(mutant==="swap-slots")out[r].edges.reverse();
    return {nodes:out,root:r};
  }
  function verify(src,root,dst){
    const todo=[[root,dst.root]],fwd=new Map(),rev=new Map(),old=new Set(src);
    for(let k=0;k<todo.length;k++){
      const [a,b]=todo[k];
      check(a>=0&&b>=0&&a<src.length&&b<dst.nodes.length,"edge range");
      if(fwd.has(a)){check(fwd.get(a)===b,"alias topology");continue;}
      check(!rev.has(b),"noninjective clone");
      const x=src[a],y=dst.nodes[b];
      check(!old.has(y)&&x.edges!==y.edges,"shared mutable storage");
      check(x.value===y.value&&x.edges.length===y.edges.length,"payload or arity");
      fwd.set(a,b);rev.set(b,a);
      for(let i=0;i<x.edges.length;i++){
        const p=x.edges[i],q=y.edges[i];
        check((p===-1)===(q===-1),"null edge mismatch");
        if(p!==-1)todo.push([p,q]);
      }
    }
    check(fwd.size===dst.nodes.length,"extra unreachable clones");
    check(new Set(dst.nodes).size===dst.nodes.length,"duplicate destination objects");
    return fwd.size;
  }
  function features(nodes,root){
    const reached=new Set(),active=new Set();let cycle=false,alias=false;
    function visit(i){if(i===-1)return;if(active.has(i))cycle=true;if(reached.has(i)){alias=true;return;}reached.add(i);active.add(i);for(const j of nodes[i].edges)visit(j);active.delete(i);}
    visit(root);return [cycle,alias];
  }
  for(let code=0;code<graphs;code++){
    let n=code;
    const nodes=Array.from({length:N},(_,i)=>({value:i,edges:Array.from({length:2},()=>{const e=n%choices-1;n=Math.floor(n/choices);return e;})}));
    for(let root=0;root<N;root++){
      const before=JSON.stringify(nodes);
      const dst=clone(nodes,root);
      visited+=verify(nodes,root,dst);
      const [cycle,alias]=features(nodes,root);cycles+=Number(cycle);aliased+=Number(alias);
      dst.nodes[dst.root].value=99;dst.nodes[dst.root].edges[0]=-1;
      check(JSON.stringify(nodes)===before,"clone mutation changes source");
      for(const m of ["forget-alias","reuse-root","swap-slots"]){
        if(killed.has(m))continue;
        try{verify(nodes,root,clone(nodes,root,m));}catch(e){if(!["edge range","alias topology","noninjective clone","shared mutable storage","payload or arity","null edge mismatch","extra unreachable clones","duplicate destination objects"].includes(e.message))throw e;killed.add(m);}
      }
      cases++;
    }
  }
  check(killed.size===3,"mutation detection");
  return {graphs,cases,visited,cyclicCases:cycles,repeatedReachability:aliased,mutants:killed.size};
}

test('bounded deep-copy graph bijection with cycles and aliases',()=>{
  assert.deepEqual(verifyCyclicCopyModel(),{"graphs":4096,"cases":12288,"visited":26400,"cyclicCases":11136,"repeatedReachability":11298,"mutants":3});
});

// Bounded sequential reference transaction, not compiler/runtime evidence.
// Enumerates every fault site in each rooted three-node/two-edge graph.
// No concurrent observer, throwing destructor, allocator reuse or nested transaction.
function checkCopyRollback(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 const N=3,limit=(N+1)**(N*2);
 let cases=0,success=0,failed=0,allocated=0;const mutants=["publish-early","leak-on-failure","drop-old-on-failure"];const killed=new Set();
 // Transactional destination with prior value and private allocation journal.
 // Faults happen before each allocation, edge fixup or commit.
 function run(graph,root,fault,mutant=""){
  const old={tag:"old",value:42},source=JSON.stringify(graph);
  const slot={value:old};const live=new Set([old]),journal=[],memo=new Map(),work=[];
  let events=0,committed=false,aborted=false;
  const tick=()=>{if(events++===fault)throw new Error("injected allocation/fixup failure")};
  function alloc(i){
   if(i===-1)return null;
   if(memo.has(i))return memo.get(i);
   tick();const dst={value:i,edges:[]};live.add(dst);journal.push(dst);memo.set(i,dst);work.push([i,dst]);
   if(mutant==="publish-early"&&i===root)slot.value=dst;
   return dst;
  }
  try{
   const result=alloc(root);
   for(let k=0;k<work.length;k++){const [i,dst]=work[k];for(const e of graph[i]){tick();dst.edges.push(alloc(e));}}
   tick();slot.value=result;live.delete(old);committed=true;
  }catch(e){
   if(e.message!=="injected allocation/fixup failure")throw e;
   aborted=true;
   for(const dst of journal)if(mutant!=="leak-on-failure")live.delete(dst);
   if(mutant==="drop-old-on-failure")live.delete(old);
  }
  check(JSON.stringify(graph)===source,"source changed");
  if(aborted){check(!committed&&slot.value===old&&live.size===1&&live.has(old),"rollback violation");}
  else{
   check(committed&&!live.has(old)&&live.has(slot.value)&&live.size===memo.size,"publication violation");
   const seen=new Set(),todo=[slot.value];
   for(let k=0;k<todo.length;k++){const x=todo[k];if(seen.has(x))continue;seen.add(x);check(live.has(x)&&x.edges.length===2,"incomplete published graph");for(const e of x.edges)if(e!==null)todo.push(e);}
   check(seen.size===live.size,"unreachable live allocation");
  }
  return {committed,events,allocations:journal.length};
 }
 for(let code=0;code<limit;code++){
  let q=code;const g=Array.from({length:N},()=>Array.from({length:2},()=>{const x=q%(N+1)-1;q=Math.floor(q/(N+1));return x;}));
  for(let root=0;root<N;root++){
   const baseline=run(g,root,-1);check(baseline.committed,"baseline failed");success++;cases++;
   for(let f=0;f<baseline.events;f++){
    const r=run(g,root,f);check(!r.committed,"fault did not abort");failed++;cases++;allocated+=r.allocations;
    for(const m of mutants){if(killed.has(m))continue;try{run(g,root,f,m);}catch(e){if(e.message!=="rollback violation")throw e;killed.add(m);}}
   }
  }
 }
 check(killed.size===mutants.length,"mutation coverage");
 return {graphs:limit,cases,success,failed,rolledBackAllocations:allocated,mutants:killed.size};
}

test('bounded deep-copy publication and failure-atomic rollback',()=>{
  assert.deepEqual(checkCopyRollback(),{"graphs":4096,"cases":103776,"success":12288,"failed":91488,"rolledBackAllocations":147360,"mutants":3});
});

// Candidate bounded linearized reference model: two independently identified
// arena incarnations, each with one modeled allocation, two loan slots and
// three non-recycling receipt IDs. Shared and exclusive loans refer to the
// same allocation within an incarnation. The issuer identity is assumed
// authenticated; no proof of actual token representation, memory ordering,
// cancellation, or compiled guest execution. Counts are model-only.
function verifyReceiptComposition(){
  const fail=m=>{throw Error(m)};
  const max=3, empty=()=>[0,1,0,0,0,0]; // phase, next, receipt/mode per slot; 1 shared, 2 exclusive
  const actions=[];
  for(let target=0;target<2;target++)for(let issuer=0;issuer<2;issuer++){
    for(let slot=0;slot<2;slot++){
      for(let mode=1;mode<=2;mode++)actions.push({target,issuer,slot,mode,op:"acquire"});
      for(let ticket=0;ticket<=max+1;ticket++)actions.push({target,issuer,slot,ticket,op:"release"});
    }
    for(const op of ["retire","destroy"])actions.push({target,issuer,op});
  }
  function step(s,a,mutant=""){
    const {target,issuer,slot,op}=a;
    const x=s[target], [phase,next,r0,m0,r1,m1]=x, i=2+slot*2;
    if(issuer!==target&&mutant!=="ignore-domain")return null;
    const y=x.slice();
    if(op==="acquire"){
      if(phase!==0||x[i]!==0||next>max&&mutant!=="wrap-counter")return null;
      if(mutant!=="ignore-exclusive"&&(m0===2||m1===2||a.mode===2&&(r0!==0||r1!==0)))return null;
      y[i]=next>max?1:next;y[i+1]=a.mode;y[1]=next>max?2:next+1;
    }else if(op==="release"){
      if(phase===2||x[i]===0||a.ticket!==x[i]&&mutant!=="ignore-receipt")return null;
      y[i]=y[i+1]=0;
    }else if(op==="retire"){
      if(phase!==0)return null;y[0]=1;
    }else{
      if(phase!==1||(r0!==0||r1!==0)&&mutant!=="destroy-with-loan")return null;y[0]=2;
    }
    const out=s.slice();out[target]=y;return out;
  }
  function oracle(s,a){
    if(a.target!==a.issuer)return false;
    const [phase,next,...raw]=s[a.target];
    const live=[{id:raw[0],mode:raw[1]},{id:raw[2],mode:raw[3]}].filter(x=>x.id>0);
    const selected=raw[2*a.slot];
    switch(a.op){
      case "acquire":return phase===0&&next<=max&&selected===0&&
        (a.mode===1?live.every(x=>x.mode===1):live.length===0);
      case "release":return phase!==2&&selected>0&&selected===a.ticket;
      case "retire":return phase===0;
      case "destroy":return phase===1&&live.length===0;
    }
    fail("unknown operation");
  }
  function invariant(x){
    const [p,n,a,am,b,bm]=x;
    if(!(p>=0&&p<=2&&n>=1&&n<=max+1&&a>=0&&a<n&&b>=0&&b<n&&
      (a===0?am===0:am===1||am===2)&&(b===0?bm===0:bm===1||bm===2)&&
      (!a||!b||a!==b)&&(!(a&&b)||am===1&&bm===1)&&(p!==2||!a&&!b)))fail("state invariant");
  }
  const initial=[empty(),empty()], key=s=>JSON.stringify(s), seen=new Set([key(initial)]), queue=[initial];
  const mutants=["ignore-domain","ignore-receipt","ignore-exclusive","destroy-with-loan","wrap-counter"],killed=new Set();
  let accepted=0,denied=0,cross=0,replay=0,coexisting=0,exclusive=0;
  for(let k=0;k<queue.length;k++){
    const s=queue[k];s.forEach(invariant);
    for(const a of actions){
      const next=step(s,a), expected=oracle(s,a);
      if(Boolean(next)!==expected)fail("admission mismatch");
      if(!next){
        denied++;
        if(a.target!==a.issuer)cross++;
        if(a.op==="release"&&a.target===a.issuer&&a.ticket>0&&a.ticket<s[a.target][1]&&s[a.target][2+a.slot*2]!==a.ticket)replay++;
      }else{
        accepted++;
        const x=s[a.target],y=next[a.target],i=2+a.slot*2;
        if(key(next[1-a.target])!==key(s[1-a.target]))fail("cross-incarnation mutation");
        invariant(y);
        if(a.op==="acquire"){
          if(y[i]!==x[1]||y[i+1]!==a.mode||y[1]!==x[1]+1||y[0]!==x[0])fail("issuance");
          if(a.mode===1&&x[2+(1-a.slot)*2])coexisting++;
          if(a.mode===2)exclusive++;
        }
        if(a.op==="release"&&(y[i]!==0||y[i+1]!==0||y[1]!==x[1]||y[0]!==x[0]))fail("release");
        if((a.op==="acquire"||a.op==="release")&&(y[2+(1-a.slot)*2]!==x[2+(1-a.slot)*2]||y[3+(1-a.slot)*2]!==x[3+(1-a.slot)*2]))fail("other loan changed");
        if((a.op==="retire"||a.op==="destroy")&&(y[0]!==x[0]+1||key(y.slice(1))!==key(x.slice(1))))fail("lifecycle");
        const id=key(next);if(!seen.has(id)){seen.add(id);queue.push(next);}
      }
      for(const m of mutants)if(!killed.has(m)&&Boolean(step(s,a,m))!==expected)killed.add(m);
    }
  }
  if(killed.size!==mutants.length||!cross||!replay||!coexisting||!exclusive)fail("insufficient coverage");
  return {states:seen.size,actionsPerState:actions.length,accepted,denied,crossIncarnationDenials:cross,replayedOrWrongSlotDenials:replay,coexistingSharedAcquisitions:coexisting,exclusiveAcquisitions:exclusive,mutants:killed.size};
}

test('bounded receipt identity, exclusive admission and cross-incarnation retirement',()=>{
  assert.deepEqual(verifyReceiptComposition(),{"states":3600,"actionsPerState":64,"accepted":13200,"denied":217200,"crossIncarnationDenials":115200,"replayedOrWrongSlotDenials":24000,"coexistingSharedAcquisitions":720,"exclusiveAcquisitions":720,"mutants":5});
});
