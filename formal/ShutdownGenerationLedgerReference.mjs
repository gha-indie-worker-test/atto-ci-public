// Two-slot shutdown generation ledger; serialized transitions only.
// Bound 2 exercises exhaustion. No production, JMM or scheduler proof.
const max=2, initial={g:0,slots:[-1,-1],seen:false};
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const copy=s=>({g:s.g,slots:s.slots.slice(),seen:s.seen});
function oracle(s,e){
  if(e.g!==s.g)return s;
  if(e.kind==="publish"){
    if(![0,1].includes(e.slot)||![0,1,2].includes(e.result)||s.slots[e.slot]!==-1)return s;
    const t=copy(s);t.slots[e.slot]=e.result;return t;
  }
  if(e.kind==="observe"&&!s.seen&&s.slots.every(v=>v>=0))return {...copy(s),seen:true};
  if(e.kind==="restart"&&s.seen&&s.g<max)return {g:s.g+1,slots:[-1,-1],seen:false};
  return s;
}
function candidate(s,e,m=""){
  if(e.g!==s.g&&m!=="stale")return s;
  const t=copy(s);
  switch(e.kind){
    case "publish":
      if(e.slot<0||e.slot>=2||e.result<0||e.result>2)return s;
      if(t.slots[e.slot]>=0&&m!=="overwrite")return s;
      t.slots[e.slot]=e.result;return t;
    case "observe":
      if(t.seen||(t.slots.includes(-1)&&m!=="early"))return s;
      t.seen=true;return t;
    case "restart":
      if(!t.seen&&m!=="prematureRestart")return s;
      if(t.g===max&&m!=="wrap")return s;
      return {g:(t.g+1)%(max+1),slots:[-1,-1],seen:false};
  }
  return s;
}
const events=[];
for(let g=-1;g<=max+1;g++){
  for(let slot=-1;slot<=2;slot++)for(let result=-1;result<=3;result++)events.push({kind:"publish",g,slot,result});
  events.push({kind:"observe",g},{kind:"restart",g});
}
const queue=[initial], visited=new Set([JSON.stringify(initial)]);
let edges=0,accepted=0,rejected=0,staleDenied=0,exhaustedDenied=0;
const mutants={stale:0,overwrite:0,early:0,prematureRestart:0,wrap:0};
for(let i=0;i<queue.length;i++){
  const s=queue[i];
  if(s.seen&&s.slots.includes(-1))throw Error("invalid reachable state");
  for(const e of events){
    const expected=oracle(s,e),actual=candidate(s,e);
    if(!eq(expected,actual))throw Error("oracle mismatch");
    edges++;
    if(eq(s,expected)){
      rejected++;
      if(e.g!==s.g)staleDenied++;
      if(e.kind==="restart"&&e.g===s.g&&s.g===max&&s.seen)exhaustedDenied++;
    }else{
      accepted++;const key=JSON.stringify(expected);
      if(!visited.has(key)){visited.add(key);queue.push(expected);}
    }
    for(const m of Object.keys(mutants))if(!eq(candidate(s,e,m),expected))mutants[m]++;
  }
}
if(queue.length!==75||edges!==8250||accepted+rejected!==edges||!staleDenied||!exhaustedDenied||Object.values(mutants).some(n=>n===0))throw Error("incomplete enumeration");
console.log(JSON.stringify({states:queue.length,edges,accepted,rejected,staleDenied,exhaustedDenied,mutants}));
