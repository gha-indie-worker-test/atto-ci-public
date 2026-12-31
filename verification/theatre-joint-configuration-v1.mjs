// Finite joint-configuration admission oracle. Assumes authenticated durable
// votes for one transition prefix; not a Raft election/log replication proof.
const pop=x=>{let n=0;while(x){x&=x-1;n++}return n};
function majority(mask,roster){return pop(mask&roster)>pop(roster)/2}
const old=0b00011111, next=0b11111000, union=old|next;
function admission(a,b,stage,claim,mode="correct"){
  if(claim.stage!==stage&&mode!=="stale_stage")return false;
  if(claim.term!==2||claim.index!==10||claim.prefix!==7&&mode!=="wrong_prefix")return false;
  if((a&~old)||(b&~next))return false;
  const left=majority(a,old),right=majority(b,next);
  return stage===0?left:stage===1?(mode==="old_only"?left:mode==="new_only"?right:left&&right):right;
}
let checks=0,jointCount=0;
for(let a=0;a<=union;a++)for(let b=0;b<=union;b++){
  for(let stage=0;stage<3;stage++){
    const want=!(a&~old)&&!(b&~next)&&(stage===0?pop(a)>=3:stage===1?pop(a)>=3&&pop(b)>=3:pop(b)>=3);
    const got=admission(a,b,stage,{stage,term:2,index:10,prefix:7});
    if(got!==want)throw Error("admission mismatch");checks++;
    if(stage===1&&got)jointCount++;
  }
}
const quorumSets=(r)=>Array.from({length:256},(_,x)=>x).filter(x=>!(x&~r)&&majority(x,r));
const o=quorumSets(old),n=quorumSets(next);
let intersections=0,disjoint=0;
for(const a of o)for(const b of n)if(!(a&b))disjoint++;
for(const a of o)for(const b of o)for(const c of n)for(const d of n){
  if(!(a&b)||!(c&d))throw Error("joint intersection lost");
  intersections++;
}
if(!disjoint||!jointCount)throw Error("vacuous");
const good={stage:1,term:2,index:10,prefix:7};
const negative=[
 ["old_only",0b111,0,good],
 ["new_only",0,0b111000,good],
 ["wrong_prefix",0b111,0b111000,{...good,prefix:8}],
 ["stale_stage",0b111,0b111000,{...good,stage:0}]
];
for(const [m,a,b,c] of negative)if(admission(a,b,1,c)||!admission(a,b,1,c,m))throw Error("mutant not detected "+m);
// Durable obligations can only be retired by a committed terminal decision
// and all required applications. Configuration and lease changes never retire them.
function explore(mode="correct"){
 // stage 0 old/1 joint/2 new; prepared, decision, applied, online, durable snapshot debt
 const initial=[0,0,0,0,1,0],q=[{s:initial,parent:-1,label:"start"}],seen=new Set([initial.join(",")]);
 let edges=0,retained=0,recovered=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],[stage,prepared,decision,applied,online,debt]=s;
  const fail=why=>{let path=[];for(let j=i;j>0;j=q[j].parent)path.push(q[j].label);return{mode,why,path:path.reverse()}};
  if(prepared&&!applied&&!debt)return fail("unresolved prepare lost");
  if(applied&&decision!==1)return fail("apply without commit");
  if(stage===2&&debt)retained++;
  const add=(changes,label)=>{const t=s.slice();for(const [k,v] of changes)t[k]=v;edges++;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,parent:i,label})}};
  if(online){add([[4,0]],"crash")}else{recovered++;add([[4,1]],"restore durable state");continue}
  if(!prepared&&!decision)add([[1,1],[5,1]],"durable prepare");
  if(prepared&&!decision){add([[2,1]],"commit");add([[2,2],[1,0],[5,0]],"abort")}
  if(decision===1&&!applied)add([[3,1],[5,0]],"apply and retire obligation");
  if(stage<2)add([[0,stage+1],[5,mode==="drop_reconfig"?0:debt]],"commit membership transition");
  add([[5,mode==="drop_snapshot"?0:debt]],"compact durable snapshot");
 }
 if(mode!=="correct")throw Error("mutant survived "+mode);
 if(!retained||!recovered)throw Error("vacuous recovery");
 return {mode,states:q.length,edges,retained,recovered};
}
const states=[explore(),explore("drop_reconfig"),explore("drop_snapshot")];
if(states.slice(1).some(v=>!v.why))throw Error("missing negative control");
console.log(JSON.stringify({checks,jointCount,intersections,disjoint,negative:negative.length,states}));
