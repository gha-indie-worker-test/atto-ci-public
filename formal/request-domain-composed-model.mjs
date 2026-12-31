// Composed bounded abstract request-domain and loan-ticket model.
function verify(mut="none"){
 // two domains, two generations, two non-recycled tickets (read or write).
 const empty=()=>({g:0,p:0,t:[],v:0,r:0});
 const key=JSON.stringify, initial=[empty(),empty()], ops=["begin","readloan","writeloan","read","write","release","cancel","finish"];
 const actions=[];
 for(let actor=0;actor<2;actor++)for(let target=0;target<2;target++)for(let g=0;g<=2;g++)for(const op of ops){
   for(const id of ["read","write","release"].includes(op)?[1,2]:[0])actions.push({actor,target,g,op,id});
 }
 function step(s,a){
  const n=s.map(x=>({...x,t:[...x.t]})),x=n[a.target];
  if(a.actor!==a.target&&mut!=="foreign")return [s,"deny"];
  if(a.g!==x.g&&mut!=="generation")return [s,"deny"];
  const live=x.t.filter(t=>t!=="X"), i=a.id-1;
  const retire=()=>{x.p=0;x.r++;x.v=0};
  if(a.op==="begin"){if(x.p!==0||x.g===2)return [s,"deny"];x.g++;x.p=1;x.t=[];x.v=0;return [n,"ok"]}
  if(!x.p)return [s,"deny"];
  if(a.op==="release"){
   if(!["R","W"].includes(x.t[i]))return [s,"deny"];
   x.t[i]="X";if(x.p===2&&(live.length===1||mut==="early"))retire();return [n,"ok"];
  }
  if(x.p!==1&&mut!=="drain")return [s,"deny"];
  if(a.op==="cancel"||a.op==="finish"){if(live.length)x.p=2;else retire();return [n,"ok"]}
  if(a.op==="readloan"||a.op==="writeloan"){
   const w=a.op==="writeloan";
   if(x.t.length===2||(w?live.length>0:live.includes("W")))return [s,"deny"];
   x.t.push(w?"W":"R");return [n,"ticket:"+x.t.length];
  }
  if(a.op==="read"&&["R","W"].includes(x.t[i]))return [s,"value:"+x.v];
  if(a.op==="write"&&x.t[i]==="W"){x.v^=1;return [n,"ok"]}
  return [s,"deny"];
 }
 function oracle(s,a){
  const x=s[a.actor], n=s.map(y=>({...y,t:[...y.t]})),y=n[a.actor];
  const ids=x.t.map((t,i)=>t!=="X"?i+1:0).filter(Boolean);
  const writer=x.t.indexOf("W")+1;
  if(a.actor!==a.target||a.g!==x.g)return [s,"deny"];
  if(a.op==="begin"&&x.p===0&&x.g<2){n[a.actor]={g:x.g+1,p:1,t:[],v:0,r:x.r};return [n,"ok"]}
  if(a.op==="release"&&x.p!==0&&ids.includes(a.id)){
   y.t[a.id-1]="X";if(x.p===2&&ids.length===1){y.p=0;y.v=0;y.r++}return [n,"ok"];
  }
  if(x.p!==1)return [s,"deny"];
  if(["cancel","finish"].includes(a.op)){y.p=ids.length?2:0;if(!ids.length){y.v=0;y.r++}return [n,"ok"]}
  if(a.op==="readloan"&&x.t.length<2&&!writer){y.t.push("R");return [n,"ticket:"+y.t.length]}
  if(a.op==="writeloan"&&x.t.length<2&&!ids.length){y.t.push("W");return [n,"ticket:"+y.t.length]}
  if(a.op==="read"&&ids.includes(a.id))return [s,"value:"+x.v];
  if(a.op==="write"&&writer===a.id){y.v=1-x.v;return [n,"ok"]}
  return [s,"deny"];
 }
 const queue=[initial], seen=new Set([key(initial)]), controls=new Set();let transitions=0;
 for(let i=0;i<queue.length;i++){
  const s=queue[i];
  for(const a of actions){
   const [n,out]=step(s,a),[expected,want]=oracle(s,a);transitions++;
   if(key(n)!==key(expected)||out!==want||key(n[1-a.actor])!==key(s[1-a.actor]))return {mut,error:"transition mismatch",state:s,action:a};
   for(const x of n){const live=x.t.filter(t=>t!=="X");if(x.g!==x.r+(x.p?1:0)||(!x.p&&(live.length||x.v))||(x.p===2&&!live.length)||(live.includes("W")&&live.length!==1))return {mut,error:"invariant",state:s,action:a}}
   const x=s[a.actor],z=s[1-a.actor];
   if(x.p===2&&z.p===1&&a.actor===a.target&&a.g===x.g&&a.op==="release"&&out==="ok")controls.add("drain_with_live_neighbor");
   if(x.p===1&&z.p===1&&a.actor===a.target&&a.g===x.g&&a.op==="write"&&out==="ok"&&z.v===1)controls.add("independent_dirty_neighbor");
   if(a.actor!==a.target&&a.op==="release"&&a.g===s[a.target].g&&s[a.target].t[a.id-1]==="R"&&out==="deny")controls.add("foreign_live_release");
   if(x.g===2&&x.p&&a.actor===a.target&&a.g===1&&a.op==="release"&&x.t[a.id-1]==="R"&&out==="deny")controls.add("stale_live_release");
   if(!seen.has(key(n))){seen.add(key(n));queue.push(n)}
  }
 }
 return {mut,states:seen.size,transitions,controls:[...controls].sort()};
}
function run(){const base=verify();if(base.error||base.controls.length!==4)throw Error(JSON.stringify(base));const mutations=["foreign","generation","early","drain"].map(verify);if(mutations.some(x=>!x.error))throw Error("missing mutation");return {classification:"HOST_ABSTRACT_ONLY; GUESTS=NOT_EXECUTED",base,mutations}}
console.log(JSON.stringify(run(),null,2));
