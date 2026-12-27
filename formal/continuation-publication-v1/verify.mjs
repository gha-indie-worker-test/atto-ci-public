// Abstract publication/lease model; acquire/release visibility is modeled, not C11/JMM proof.
function verify(){
 const initial={g:1,phase:"ready",owner:-1,lease:0,value:0,pub:0,cache:[0,0],written:false,stop:false,last:-1};
 const actions=[...([0,1].flatMap(w=>[1,2].map(g=>["claim",w,g]))),["write"],["request"],["release"],["stop"],["recycle"]];
 const copy=s=>JSON.parse(JSON.stringify(s)), key=JSON.stringify;
 function step(s,a,m=""){
  const [op,w,g]=a,t=copy(s);
  if(op==="claim"){if(s.phase!=="ready"||s.stop||(g!==s.g&&m!=="staleClaim"))return null;t.owner=w;t.lease=g;t.phase="running";t.written=false;if(m!=="noAcquire")t.cache[w]=s.pub;}
  else if(op==="write"){if(s.phase!=="running"||s.written||s.stop||s.value>=3)return null;t.value=s.cache[s.owner]+1;t.cache[s.owner]=t.value;t.written=true;}
  else if(op==="request"){if(s.phase!=="running"||(!s.written&&!s.stop))return null;t.phase="parking";if(m==="earlyQueue")t.phase="ready";}
  else if(op==="release"){if(s.phase!=="parking")return null;if(m!=="noPublish")t.pub=s.value;t.last=s.owner;t.owner=-1;t.lease=0;t.written=false;t.phase=s.stop||s.value===3?"retired":"ready";}
  else if(op==="stop"){if(s.stop||s.phase==="retired")return null;t.stop=true;if(s.phase==="ready"||m==="earlyRetire")t.phase="retired";}
  else if(op==="recycle"){if(s.phase!=="retired"||s.g===2)return null;return {...initial,g:2,cache:s.cache.slice()};}
  else throw Error(op);
  return t;
 }
 function violation(s,a,t){
  const active=t.phase==="running"||t.phase==="parking";
  if(active!==(t.owner!==-1))return "physical lease/phase";
  if(active&&t.lease!==t.g)return "generation fence";
  if(active&&t.cache[t.owner]!==t.value)return "acquire visibility";
  if(t.phase==="ready"&&t.pub!==t.value)return "release publication";
  if(a?.[0]==="write"&&t.value!==s.value+1)return "lost update";
  return "";
 }
 const q=[initial],seen=new Set([key(initial)]),mutants=Object.fromEntries(["staleClaim","noAcquire","earlyQueue","noPublish","earlyRetire"].map(m=>[m,null]));
 let edges=0,denied=0,changedCarrier=0,recycles=0,stoppedOwned=0;
 for(let i=0;i<q.length;i++){
  const s=q[i];if(s.stop&&s.owner!==-1)stoppedOwned++;
  for(const a of actions){
   const t=step(s,a);if(t){edges++;const err=violation(s,a,t);if(err)throw Error(err+key({s,a,t}));if(a[0]==="claim"&&s.last>=0&&a[1]!==s.last)changedCarrier++;if(a[0]==="recycle")recycles++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);}}else denied++;
   for(const m of Object.keys(mutants)){if(mutants[m])continue;const bad=step(s,a,m);if(bad){const err=violation(s,a,bad);if(err)mutants[m]={reason:err,action:a};}}
  }
 }
 if(!changedCarrier||!recycles||!stoppedOwned||Object.values(mutants).some(x=>!x))throw Error("vacuous coverage");
 return {states:q.length,edges,denied,changedCarrier,recycles,stoppedOwned,mutants};
}
const receipt=verify();
if(JSON.stringify(receipt)!=="{\"states\":398,\"edges\":539,\"denied\":3043,\"changedCarrier\":22,\"recycles\":25,\"stoppedOwned\":160,\"mutants\":{\"staleClaim\":{\"reason\":\"generation fence\",\"action\":[\"claim\",0,2]},\"noAcquire\":{\"reason\":\"acquire visibility\",\"action\":[\"claim\",1,1]},\"earlyQueue\":{\"reason\":\"physical lease/phase\",\"action\":[\"request\"]},\"noPublish\":{\"reason\":\"release publication\",\"action\":[\"release\"]},\"earlyRetire\":{\"reason\":\"physical lease/phase\",\"action\":[\"stop\"]}}}")throw Error('coverage changed');
console.log('CONTINUATION_PUBLICATION_MODEL_PASS '+JSON.stringify(receipt));
