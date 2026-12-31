// Host oracle, NOT compiler-backed guest or real concurrent execution.
const result = (function runContractOracle() {
  // Sequential host model only. Not a production scheduler or a compiler.
  let assertions=0;
  const check=(v,m)=>{assertions++;if(!v)throw new Error(m)};
  class Selection {
    constructor(generation=1){this.generation=generation;this.phase="pending";this.waiters=new Set([0,1]);this.queues=[[11],[22]];this.winner=null;this.ticket=null;this.cancelled=false;this.calls=0;this.value=null;}
    commit(i,g=this.generation){
      if(g!==this.generation||this.phase!=="pending"||!this.waiters.has(i)||!this.queues[i].length)return null;
      this.phase="committed";this.winner=i;this.waiters.clear();this.ticket=Object.freeze({g,i,payload:this.queues[i].shift()});return this.ticket;
    }
    cancel(){if(this.phase==="pending"){this.waiters.clear();this.phase="cancelled";return true}if(this.phase==="committed"&&!this.cancelled){this.cancelled=true;return true}return false}
    finish(ticket,lane,cleanupDone){
      if(this.phase!=="committed"||ticket!==this.ticket||lane!=="owner"||!cleanupDone)return false;
      this.calls++;this.phase=this.cancelled?"cancelled":"success";if(!this.cancelled)this.value=ticket.payload;return true;
    }
  }
  function permutations(a){if(!a.length)return [[]];return a.flatMap((x,i)=>permutations(a.filter((_,j)=>j!==i)).map(y=>[x,...y]))}
  let schedules=0;
  for(const order of permutations(["left","right","cancel","stale","finish","wrongLane","earlyCleanup"])){
    const s=new Selection(7);let t=null;
    for(const op of order){
      if(op==="left"||op==="right"){const x=s.commit(op==="left"?0:1);if(x)t=x;}
      if(op==="cancel")s.cancel();
      if(op==="stale")check(s.commit(0,6)===null,"stale generation committed");
      if(op==="finish")s.finish(t,"owner",true);
      if(op==="wrongLane")check(!s.finish(t,"reactor",true),"reactor callback ran guest");
      if(op==="earlyCleanup")check(!s.finish(t,"owner",false),"settled before cleanup");
      check(s.queues.flat().length===(s.winner===null?2:1),"double or phantom consumption");
      check(s.calls<=1,"duplicate arm completion");
      if(s.phase!=="pending")check(s.waiters.size===0,"leaked loser waiter");
    }
    if(s.phase==="committed")s.finish(t,"owner",true);
    check(!s.finish(t,"owner",true),"duplicate finish");
    if(s.winner===null){check(s.phase==="cancelled"&&s.queues.flat().length===2,"precommit cancel consumed");}
    else {check(s.queues[1-s.winner].length===1,"loser lost data");check(s.phase==="success"||s.phase==="cancelled","nonterminal result");}
    schedules++;
  }
  // Abstract payload descriptors, not actual Atto values. Unknown/cyclic graph fails closed.
  function admissible(root,actorBoundary){
    const active=new Set(),done=new Set();
    function visit(x){
      if(!x||typeof x!=="object")return false;
      if(active.has(x))return false;
      if(done.has(x))return true;
      active.add(x);
      let ok=false;
      if(x.kind==="data")ok=true;
      else if(x.kind==="callable")ok=!actorBoundary&&x.safe===true&&Array.isArray(x.captures)&&x.captures.every(visit);
      else if(x.kind==="box"||x.kind==="tuple"||x.kind==="record"||x.kind==="erased")ok=Array.isArray(x.children)&&x.children.every(visit);
      active.delete(x);if(ok)done.add(x);return ok;
    }return visit(root);
  }
  const d={kind:"data"},f={kind:"callable",safe:true,captures:[d]},bad={kind:"callable",safe:false,captures:[d]};
  const cyclic={kind:"box",children:[]};cyclic.children.push(cyclic);
  const cases=[[d,true,true],[f,true,false],[bad,false,false],[{kind:"erased",children:[{kind:"tuple",children:[d,f]}]},true,false],[{kind:"record",children:[d,d]},true,true],[{kind:"opaque"},false,false],[cyclic,false,false],[{kind:"callable",safe:true,captures:[bad]},false,false],[{kind:"box",children:[{kind:"callable",safe:true,captures:[]}]},true,false]];
  for(const [payload,local,actor] of cases){check(admissible(payload,false)===local,"local payload policy");check(admissible(payload,true)===actor,"actor payload policy");}
  return {schedules,assertions,payloadAssertions:cases.length*2,scope:"sequential host oracle only"};
})();
console.log(JSON.stringify(result));

// Bounded descriptor ownership, FAIR and physical ACK model; not a compiler proof.
function dynamicDescriptorOracle(mode){
 // Bounded model: two independent invocations, two versions, two always-ready cases.
 // phases: 0 fresh, 1 pending, 2 committed, 3 logical terminal, 4 physically retired.
 // refs include one current-cache owner; debt counts each nonretired admission.
 const initial=[0,[0,0],[1,0],0,[[0,-1,-1],[0,-1,-1]]];
 const q=[initial],seen=new Set([JSON.stringify(initial)]),paths=new Map([[JSON.stringify(initial),[]]]);
 let transitions=0,violations=0,witness=null;
 for(let k=0;k<q.length;k++){
  const [v,credit,refs,debt,inv]=q[k],moves=[],key=JSON.stringify(q[k]);
  const add=(s,op)=>moves.push([s,op]);
  if(v===0){const r=refs.slice();r[0]--;r[1]++;add([1,credit,r,debt,inv],"mutate");}
  // Version exhaustion is rejection without changes.
  if(v===1)add(q[k],"reject-exhausted-version");
  for(let i=0;i<2;i++){
   const [phase,g,w]=inv[i];
   const change=(p,ng,nw,cc,rr,dd,op)=>{const a=inv.map(x=>x.slice());a[i]=[p,ng,nw];add([v,cc,rr,dd,a],`${i}:${op}`);};
   if(phase===0){
    if(debt<2){const r=refs.slice();r[v]++;change(1,v,-1,credit,r,debt+1,"admit");}
    add(q[k],`${i}:failed-admission`);
   }
   if(phase===1){
    const c=credit.slice(),winner=c[g];c[mode==="global_credit"?v:g]=1-winner;
    change(2,g,winner,c,refs,debt,"commit");
    const r=refs.slice();if(mode==="early_release")r[g]--;
    change(3,g,-1,credit,r,debt-(mode==="early_release"?1:0),"cancel");
   }
   if(phase===2){
    const r=refs.slice();if(mode==="early_release")r[g]--;
    change(3,g,w,credit,r,debt-(mode==="early_release"?1:0),"settle");
   }
   if(phase===3){const r=refs.slice();r[g]--;change(4,g,w,credit,r,debt-1,"physical-ack");}
   if(phase===4||phase===3)add(q[k],`${i}:stale-commit`);
   if(phase===4)add(q[k],`${i}:duplicate-ack`);
  }
  for(const [s,op] of moves){
   transitions++;const [nv,nc,nr,nd,ni]=s,expected=[Number(nv===0),Number(nv===1)];let live=0;
   for(const [phase,g] of ni)if(phase>=1&&phase<=3){expected[g]++;live++;}
   let bad=nd!==live||nr.some((x,i)=>x!==expected[i]);
   if(op.endsWith(":commit")&&!op.endsWith(":stale-commit")){
    const i=Number(op[0]),g=inv[i][1];bad ||= ni[i][2]!==credit[g]||nc[g]!==1-credit[g]||nc[1-g]!==credit[1-g];
   }else bad ||= nc.some((x,i)=>x!==credit[i]);
   if(bad){violations++;witness??=[...paths.get(key),op];continue;}
   const nk=JSON.stringify(s);if(!seen.has(nk)){seen.add(nk);q.push(s);paths.set(nk,[...paths.get(key),op]);}
  }
 }
 return {states:seen.size,transitions,violations,witness};
}
const dynamicResults = ['correct','global_credit','early_release'].map(dynamicDescriptorOracle);
if (JSON.stringify(dynamicResults) !== "[{\"states\":245,\"transitions\":1141,\"violations\":0,\"witness\":null},{\"states\":245,\"transitions\":1141,\"violations\":26,\"witness\":[\"0:admit\",\"mutate\",\"0:commit\"]},{\"states\":37,\"transitions\":153,\"violations\":58,\"witness\":[\"0:admit\",\"0:cancel\"]}]") throw Error('dynamic descriptor oracle mismatch');
console.log(JSON.stringify({dynamicDescriptorOracle:dynamicResults}));
