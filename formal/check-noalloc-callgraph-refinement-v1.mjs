// Bounded three-function abstract call graph refinement; not a compiler or allocator proof.
// Local eligibility is an assumption; all edges are known static direct calls.
// Cyclic graphs are conservatively rejected, even when actual recursion is bounded.
function checkCallGraph() {
 const N=3,all=Array.from({length:N},(_,i)=>i);
 const mutations=["assume-cycles","ignore-local-effect","any-callee","single-pass","skip-last-function"];
 const killed=Object.fromEntries(mutations.map(x=>[x,0]));
 let graphs=0,checks=0,certified=0,rejected=0;
 for(let edges=0;edges<2**(N*N);edges++)for(let safe=0;safe<2**N;safe++){
  const adj=all.map(i=>all.filter(j=>edges&(1<<(i*N+j))));
  const local=all.map(i=>!!(safe&(1<<i)));
  // Independent reference: each root's transitive closure must be locally
  // eligible and acyclic. Recursion is deliberately outside this profile.
  function visit(i,path){
   if(!local[i]||path.includes(i))return false;
   return adj[i].every(j=>visit(j,[...path,i]));
  }
  const expected=all.map(i=>visit(i,[]));
  function lower(m=""){
   const p=all.map(()=>m==="assume-cycles");
   for(let pass=0;pass<(m==="single-pass"?1:N);pass++){
    let changed=false;
    for(const i of all){
     if(m==="skip-last-function"&&i===N-1)continue;
     const callees=adj[i],eligible=m==="any-callee"?(callees.length===0||callees.some(j=>p[j])):callees.every(j=>p[j]);
     if(!p[i]&&(local[i]||m==="ignore-local-effect")&&eligible){p[i]=true;changed=true;}
    }
    if(!changed)break;
   }
   return p;
  }
  const got=lower();
  if(JSON.stringify(expected)!==JSON.stringify(got))throw Error(JSON.stringify({edges,safe,expected,got}));
  for(const i of all){checks++;if(got[i])certified++;else rejected++;}
  for(const m of mutations){const got=lower(m);for(const i of all)if(got[i]!==expected[i])killed[m]++;}
  graphs++;
 }
 if(Object.values(killed).some(x=>x===0))throw Error("surviving mutant");
 return {graphs,checks,certified,rejected,killed};
}
const threeNode = checkCallGraph();

 // Independent four-node strengthening: rank is the minimum synchronous
 // certification round, equivalently longest locally safe acyclic call path.
 // This is still a finite abstract graph, not production IR.
function checkFourNodeRanks() {
 const N=4, full=15, rank=new Uint8Array(N), expected=new Uint8Array(N);
 const adj=new Uint8Array(N), wrongRank=new Uint8Array(N);
 let graphs=0,checks=0,certified=0,rejected=0,rankSum=0;
 const killed={seedCycles:0,ignoreLocal:0,oneRound:0,flattenRanks:0,globalPoison:0};
 function depth(i,path,safe) {
  const bit=1<<i;
  if(!(safe&bit)||(path&bit))return 0;
  let max=0;
  for(let j=0;j<N;j++)if(adj[i]&(1<<j)){
   const d=depth(j,path|bit,safe);
   if(d===0)return 0;
   if(d>max)max=d;
  }
  return max+1;
 }
 function certify(safe,out,mode=0) {
  out.fill(0);
  let known=mode===1?full:0;
  if(mode===1)out.fill(1);
  for(let round=1;round<=(mode===3?1:N);round++){
   let next=known;
   for(let i=0;i<N;i++){
    const bit=1<<i;
    if(!(known&bit)&&(mode===2||(safe&bit))&&(adj[i]&~known)===0){
     out[i]=round;
     next|=bit;
    }
   }
   if(next===known)break;
   known=next;
  }
  return known;
 }
 for(let edges=0;edges<65536;edges++){
  for(let i=0;i<N;i++)adj[i]=(edges>>(i*N))&full;
  for(let safe=0;safe<=full;safe++){
   let allCertified=true;
   for(let i=0;i<N;i++){expected[i]=depth(i,0,safe);if(!expected[i])allCertified=false;}
   certify(safe,rank);
   for(let i=0;i<N;i++){
    if(rank[i]!==expected[i])throw Error(JSON.stringify({edges,safe,i,expected:expected[i],actual:rank[i]}));
    checks++;if(rank[i]){certified++;rankSum+=rank[i];}else rejected++;
    if(rank[i]>1)killed.flattenRanks++;
    if(rank[i]&&!allCertified)killed.globalPoison++;
   }
   for(const [mode,key] of [[1,"seedCycles"],[2,"ignoreLocal"],[3,"oneRound"]]){
    certify(safe,wrongRank,mode);
    for(let i=0;i<N;i++)if(wrongRank[i]!==expected[i])killed[key]++;
   }
   graphs++;
  }
 }
 if(graphs!==1048576||checks!==4194304||certified+rejected!==checks||Object.values(killed).some(x=>x===0))throw Error("rank census or mutation coverage");
 return {graphs,checks,certified,rejected,rankSum,killed};
}
const fourNodeRanks = checkFourNodeRanks();
// Preserve the existing single-object CI receipt and all original fields.
// Independently pin the expanded census so an incomplete traversal cannot pass.
if(fourNodeRanks.graphs!==1048576 || fourNodeRanks.checks!==4194304 ||
   fourNodeRanks.certified!==145596 || fourNodeRanks.rejected!==4048708 ||
   fourNodeRanks.rankSum!==162160 ||
   Object.keys(fourNodeRanks.killed).length!==5 ||
   Object.values(fourNodeRanks.killed).some(x=>x<=0)) throw Error("four-node receipt mismatch");
function rankWitnessChecks(){
 // A certificate covers the root's reachable finite graph. Zero means unproved.
 function verify(adj,local,rank,root){
  const n=adj.length;
  if(local.length!==n||rank.length!==n||!Number.isSafeInteger(root)||root<0||root>=n)return false;
  const seen=new Set(), todo=[root];
  while(todo.length){
   const i=todo.pop();
   if(seen.has(i))continue;
   seen.add(i);
   if(local[i]!==true||!Number.isSafeInteger(rank[i])||rank[i]<1||rank[i]>n)return false;
   let max=0;
   for(const j of adj[i]){
    if(!Number.isSafeInteger(j)||j<0||j>=n||!Number.isSafeInteger(rank[j])||rank[j]<1||rank[j]>=rank[i])return false;
    max=Math.max(max,rank[j]);
    if(!seen.has(j))todo.push(j);
   }
   if(rank[i]!==max+1)return false;
  }
  return true;
 }
 // Independent synchronous construction, used only for the exhaustive small model.
 let checks=0,accepted=0,rejected=0,forgeries=0;
 const n=3;
 for(let edges=0;edges<512;edges++)for(let mask=0;mask<8;mask++){
  const adj=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>j).filter(j=>edges&(1<<(i*n+j))));
  const local=Array.from({length:n},(_,i)=>!!(mask&(1<<i)));
  let rank=[0,0,0];
  for(let k=1;k<=n;k++)rank=rank.map((r,i)=>r||((local[i]&&adj[i].every(j=>rank[j]>0))?k:0));
  for(let i=0;i<n;i++){
   const pass=verify(adj,local,rank,i);checks++;
   if(pass!==(rank[i]>0))throw Error("rank witness disagreement");
   if(pass){accepted++;const bad=rank.slice();bad[i]++;if(verify(adj,local,bad,i))throw Error("forged root rank");forgeries++;}
   else rejected++;
  }
 }
 // Iterative verification supports deep chains without using recursive host calls.
 const size=100000,adj=Array.from({length:size},(_,i)=>i===0?[]:[i-1]),local=Array(size).fill(true),rank=Array.from({length:size},(_,i)=>i+1);
 if(!verify(adj,local,rank,size-1))throw Error("long chain");
 rank[0]=0;if(verify(adj,local,rank,size-1))throw Error("missing leaf");
 rank[0]=1;local[0]=false;if(verify(adj,local,rank,size-1))throw Error("ineligible leaf");
 local[0]=true;adj[0]=[size-1];if(verify(adj,local,rank,size-1))throw Error("cycle");
 if(verify([[]],[true],[1.5],0)||verify([[1]],[true],[1],0)||verify([[]],[true],[1],1))throw Error("invalid input");
 if(checks!==12288||accepted!==879||rejected!==11409||forgeries!==879)throw Error("rank witness census");
 return {checks,accepted,rejected,forgeries,chainNodes:size,negativeControls:6};
}
const rankWitness = rankWitnessChecks();
function weightedStackChecks(){
 // Abstract sequential synchronous calls; frame weights are assumed sound.
 // A null result means uncertified or above the chosen representable budget.
 function bound(adj,local,weights,rank,limit){
  const n=adj.length;
  if(local.length!==n||weights.length!==n||rank.length!==n||!Number.isSafeInteger(limit)||limit<0)throw Error("invalid domain");
  const result=Array(n).fill(null);
  const order=Array.from({length:n},(_,i)=>i).filter(i=>Number.isSafeInteger(rank[i])&&rank[i]>=1&&rank[i]<=n).sort((a,b)=>rank[a]-rank[b]);
  for(const i of order){
   if(local[i]!==true||!Number.isSafeInteger(weights[i])||weights[i]<0||weights[i]>limit)continue;
   let max=0,maxRank=0,ok=true;
   for(const j of adj[i]){
    if(!Number.isSafeInteger(j)||j<0||j>=n||result[j]===null||rank[j]>=rank[i]){ok=false;break;}
    max=Math.max(max,result[j]);maxRank=Math.max(maxRank,rank[j]);
   }
   if(ok&&rank[i]===maxRank+1&&max<=limit-weights[i])result[i]=weights[i]+max;
  }
  return result;
 }
 const n=3, nodes=[0,1,2];let checks=0,certified=0,rejected=0;
 for(let edges=0;edges<512;edges++)for(let mask=0;mask<8;mask++){
  const adj=nodes.map(i=>nodes.filter(j=>edges&(1<<(i*n+j))));
  const local=nodes.map(i=>!!(mask&(1<<i)));
  let rank=[0,0,0];
  for(let k=1;k<=n;k++)rank=rank.map((r,i)=>r||((local[i]&&adj[i].every(j=>rank[j]>0))?k:0));
  for(let w=0;w<8;w++){
   const weights=nodes.map(i=>1+(w>>i&1));
   function paths(i,seen){
    if(!local[i]||seen.includes(i))return null;
    const children=adj[i].map(j=>paths(j,[...seen,i]));
    if(children.some(x=>x===null))return null;
    return weights[i]+Math.max(0,...children);
   }
   const want=nodes.map(i=>paths(i,[]));
   for(const limit of [0,2,4,6]){
    const got=bound(adj,local,weights,rank,limit);
    for(const i of nodes){
     const expected=want[i]===null||want[i]>limit?null:want[i];checks++;
     if(got[i]!==expected)throw Error("weighted bound mismatch");
     if(expected===null)rejected++;else certified++;
    }
   }
  }
 }
 const max=Number.MAX_SAFE_INTEGER;
 if(bound([[1],[]],[true,true],[max,1],[2,1],max)[0]!==null)throw Error("overflow");
 if(bound([[1],[]],[true,true],[max-1,1],[2,1],max)[0]!==max)throw Error("exact boundary");
 if(bound([[1],[]],[true,true],[0,0],[2,1],0)[0]!==0)throw Error("zero frames");
 if(bound([[1],[]],[true,true],[1,1],[1,1],10)[0]!==null)throw Error("invalid rank");
 if(bound([[]],[true],[-1],[1],10)[0]!==null)throw Error("negative frame");
 if(checks!==393216||certified+rejected!==checks)throw Error("incomplete weighted census");
 return {checks,certified,rejected,boundaryControls:5};
}
const weightedStack = weightedStackChecks();
if(weightedStack.certified!==20355||weightedStack.rejected!==372861)throw Error("weighted stack receipt mismatch");
function decreasingMeasureChecks(){
 // Abstract guarded synchronous calls: edge [callee, decrement] is enabled
 // only when m >= decrement, and transfers exactly m - decrement.
 // Local eligibility includes all non-call paths for every admitted m.
 const MAX_STATES=100000;
 function certify(adj,local,weights,maxMeasure,budget){
  const n=adj.length;
  if(!Number.isSafeInteger(n)||n<1||local.length!==n||weights.length!==n||
     !Number.isSafeInteger(maxMeasure)||maxMeasure<0||
     maxMeasure>=MAX_STATES||n>Math.floor(MAX_STATES/(maxMeasure+1))||
     !Number.isSafeInteger(budget)||budget<0)return null;
  for(const row of adj){
   if(!Array.isArray(row))return null;
   for(const edge of row){
    if(!Array.isArray(edge)||edge.length!==2)return null;
    const [j,d]=edge;
    if(!Number.isSafeInteger(j)||j<0||j>=n||!Number.isSafeInteger(d)||d<=0)return null;
   }
  }
  const table=[];
  for(let m=0;m<=maxMeasure;m++){
   const row=Array(n).fill(null);
   for(let i=0;i<n;i++){
    const w=weights[i];
    if(local[i]!==true||!Number.isSafeInteger(w)||w<0||w>budget)continue;
    let peak=0,valid=true;
    for(const [j,d] of adj[i]){
     if(m<d)continue;
     const child=table[m-d][j];
     if(child===null){valid=false;break;}
     peak=Math.max(peak,child);
    }
    if(valid&&peak<=budget-w)row[i]=w+peak;
   }
   table.push(row);
  }
  return table;
 }
 const n=2, nodes=[0,1], maxMeasure=5;
 let checks=0,accepted=0,rejected=0;
 for(let graph=0;graph<81;graph++){
  let q=graph;
  const adj=nodes.map(()=>[]);
  for(const i of nodes)for(const j of nodes){const d=q%3;q=Math.floor(q/3);if(d)adj[i].push([j,d]);}
  for(let mask=0;mask<4;mask++){
   const local=nodes.map(i=>!!(mask&(1<<i)));
   for(let weightCode=0;weightCode<9;weightCode++){
    const weights=[weightCode%3,Math.floor(weightCode/3)];
    // Independent recursive enumeration with exact integer arithmetic.
    function oracle(i,m){
     if(!local[i])return null;
     let peak=0n;
     for(const [j,d] of adj[i]){
      if(m<d)continue;
      const child=oracle(j,m-d);
      if(child===null)return null;
      if(child>peak)peak=child;
     }
     return BigInt(weights[i])+peak;
    }
    const expected=Array.from({length:maxMeasure+1},(_,m)=>nodes.map(i=>oracle(i,m)));
    for(const budget of [0,2,5,12]){
     const got=certify(adj,local,weights,maxMeasure,budget);
     for(let m=0;m<=maxMeasure;m++)for(const i of nodes){
      const x=expected[m][i],want=x===null||x>BigInt(budget)?null:Number(x);
      if(got[m][i]!==want)throw Error("decreasing measure refinement mismatch");
      checks++;if(want===null)rejected++;else accepted++;
     }
    }
   }
  }
 }
 const max=Number.MAX_SAFE_INTEGER;
 const must=(condition,label)=>{if(!condition)throw Error(label);};
 must(certify([[[0,0]]],[true],[1],3,10)===null,"nondecreasing measure");
 must(certify([[[0,-1]]],[true],[1],3,10)===null,"increasing measure");
 must(certify([[[1,1]]],[true],[1],3,10)===null,"unknown target");
 must(certify([[[0,0.5]]],[true],[1],3,10)===null,"fractional measure");
 must(certify([[]],[true],[1],100000,10)===null,"state cap");
 must(certify([[],[]],[true,true],[1,1],50000,10)===null,"product cap");
 must(certify([[[0,1]]],[true],[max],1,max)[1][0]===null,"overflow");
 must(certify([[[0,1]]],[true],[max],0,max)[0][0]===max,"exact max");
 must(certify([[[0,1]]],[true],[0],4,0)[4][0]===0,"zero weight");
 must(certify([[[1,1]],[]],[true,false],[1,1],1,10)[1][0]===null,"ineligible child");
 must(certify([[[1,1]],[]],[true,false],[1,1],0,10)[0][0]===1,"disabled child");
 const chain=certify([[[0,1]]],[true],[1],99999,100000);
 must(chain[99999][0]===100000,"deep iterative recursion");
 if(checks!==139968||accepted+rejected!==checks)throw Error("recursion census");
 return {checks,accepted,rejected,boundaryControls:11,deepMeasureStates:100000};
}
const decreasingMeasure = decreasingMeasureChecks();
if(decreasingMeasure.accepted!==36262||decreasingMeasure.rejected!==103706)throw Error("decreasing measure receipt mismatch");
function continuationReservationChecks(){
 // Abstract fixed reservations. 0 free, 1 running, 2 suspended, 3 cleanup.
 // Physical release is modeled as a separate, already-quiescent transition.
 const actions=["admit","park","resume","cleanup","release"];
 function step(s,i,action,weights,budget){
  const phase=s.slots[i],w=weights[i];
  let next=phase,charged=s.charged;
  if(action==="admit"&&phase===0&&w<=budget-charged){next=1;charged+=w;}
  else if(action==="park"&&phase===1)next=2;
  else if(action==="resume"&&phase===2)next=1;
  else if(action==="cleanup"&&(phase===1||phase===2))next=3;
  else if(action==="release"&&phase===3){next=0;charged-=w;}
  else return null;
  const slots=s.slots.slice();slots[i]=next;
  return {slots,charged};
 }
 function oracle(slots,i,action,weights,budget){
  const phase=slots[i],next={admit:{0:1},park:{1:2},resume:{2:1},cleanup:{1:3,2:3},release:{3:0}}[action][phase];
  if(next===undefined)return null;
  const out=slots.map((p,j)=>j===i?next:p);
  const charge=out.reduce((sum,p,j)=>sum+(p===0?0:weights[j]),0);
  return charge<=budget?{slots:out,charged:charge}:null;
 }
 let configs=0,states=0,checks=0,accepted=0,rejected=0;
 for(let code=0;code<27;code++){
  const weights=[code%3+1,Math.floor(code/3)%3+1,Math.floor(code/9)+1];
  for(let budget=0;budget<=9;budget++){
   configs++;
   const q=[{slots:[0,0,0],charged:0}],seen=new Set(["0,0,0"]);
   for(let head=0;head<q.length;head++){
    const s=q[head];states++;
    const expectedCharge=s.slots.reduce((sum,p,j)=>sum+(p===0?0:weights[j]),0);
    if(s.charged!==expectedCharge||s.charged<0||s.charged>budget)throw Error("reservation invariant");
    for(let i=0;i<3;i++)for(const a of actions){
     const actual=step(s,i,a,weights,budget),want=oracle(s.slots,i,a,weights,budget);
     checks++;
     if(JSON.stringify(actual)!==JSON.stringify(want))throw Error("transition mismatch");
     if(!actual){rejected++;continue;}
     accepted++;
     const key=actual.slots.join(",");
     if(!seen.has(key)){seen.add(key);q.push(actual);}
    }
   }
  }
 }
 const w=[2,3,1],s={slots:[1,2,3],charged:6};
 const park=step(s,0,"park",w,6),resume=step(s,1,"resume",w,6),cleanup=step(s,0,"cleanup",w,6);
 if(park.charged!==6||resume.charged!==6||cleanup.charged!==6)throw Error("liveness phase changed charge");
 if(step(s,1,"release",w,6)!==null)throw Error("premature release");
 const released=step(s,2,"release",w,6);
 if(released.charged!==5||step(released,2,"release",w,6)!==null)throw Error("double release");
 if(step(released,2,"admit",w,5)!==null)throw Error("over budget");
 if(step(released,2,"admit",w,6).charged!==6)throw Error("exact budget");
 if(configs!==270||checks!==states*15||accepted+rejected!==checks)throw Error("census");
 return {configs,states,checks,accepted,rejected,boundaryControls:7};
}
const continuationReservation = continuationReservationChecks();
if(continuationReservation.states!==9504||continuationReservation.checks!==142560||continuationReservation.accepted!==38880||continuationReservation.rejected!==103680)throw Error("continuation reservation receipt mismatch");
function generationReservationChecks(){
 const cap=3;
 const acts=["admit","park","resume","cleanup","release"];
 function transition(s,i,op,g,weights,budget){
  const slot=s.slots[i],w=weights[i];
  let next={...slot},charge=s.charge;
  if(op==="admit"){
   if(slot.phase!==0||slot.g===cap||g!==slot.g+1||w>budget-charge)return null;
   next={phase:1,g};charge+=w;
  }else{
   if(g!==slot.g)return null;
   if(op==="park"&&slot.phase===1)next.phase=2;
   else if(op==="resume"&&slot.phase===2)next.phase=1;
   else if(op==="cleanup"&&(slot.phase===1||slot.phase===2))next.phase=3;
   else if(op==="release"&&slot.phase===3){next.phase=0;charge-=w;}
   else return null;
  }
  const slots=s.slots.map((x,j)=>i===j?next:x);
  return {slots,charge};
 }
 function oracle(s,i,op,g,weights,budget){
  const old=s.slots[i];
  const permitted=op==="admit"?(old.phase===0&&g===old.g+1&&g<=cap):g===old.g;
  if(!permitted)return null;
  const phase={admit:{0:1},park:{1:2},resume:{2:1},cleanup:{1:3,2:3},release:{3:0}}[op][old.phase];
  if(phase===undefined)return null;
  const slots=s.slots.map((v,j)=>i===j?{phase,g}:v);
  const charge=slots.reduce((a,v,j)=>a+(v.phase===0?0:weights[j]),0);
  return charge<=budget?{slots,charge}:null;
 }
 let configurations=0,states=0,checks=0,accepted=0,rejected=0,stale=0,exhausted=0;
 for(const a of [1,2])for(const b of [1,2])for(let budget=0;budget<=4;budget++){
  configurations++;const weights=[a,b];const initial={slots:[{phase:0,g:0},{phase:0,g:0}],charge:0};
  const q=[initial],seen=new Set([JSON.stringify(initial)]);
  for(let k=0;k<q.length;k++){
   const s=q[k];states++;
   if(s.charge!==s.slots.reduce((v,x,i)=>v+(x.phase?weights[i]:0),0)||s.charge>budget||s.charge<0)throw Error("charge invariant");
   for(let i=0;i<2;i++)for(const op of acts)for(let g=0;g<=cap+1;g++){
    checks++;const actual=transition(s,i,op,g,weights,budget),want=oracle(s,i,op,g,weights,budget);
    if(JSON.stringify(actual)!==JSON.stringify(want))throw Error("generation refinement disagreement");
    if(op!=="admit"&&g<s.slots[i].g){stale++;if(actual)throw Error("old generation accepted");}
    if(op==="admit"&&s.slots[i].g===cap&&s.slots[i].phase===0){exhausted++;if(actual)throw Error("generation wrapped");}
    if(!actual){rejected++;continue;}
    accepted++;
    if(actual.slots[i].g<s.slots[i].g)throw Error("generation decreased");
    const key=JSON.stringify(actual);if(!seen.has(key)){seen.add(key);q.push(actual);}
   }
  }
 }
 if(checks!==states*50||accepted+rejected!==checks||configurations!==20||stale===0||exhausted===0)throw Error("generation census");
 return {configurations,states,checks,accepted,rejected,stale,exhausted};
}
const generationReservation = generationReservationChecks();
if(generationReservation.states!==1823||generationReservation.checks!==91150||generationReservation.accepted!==4500||generationReservation.rejected!==86650)throw Error("generation reservation receipt mismatch");
console.log(JSON.stringify({...threeNode,fourNodeRanks,rankWitness,weightedStack,decreasingMeasure,continuationReservation,generationReservation}));
