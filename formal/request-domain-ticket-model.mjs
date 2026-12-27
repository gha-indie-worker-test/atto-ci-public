// Bounded ticket ledger model; atomic abstract operations, not production runtime.
function explore(mut="none"){
 // One request domain, two request generations, three ticket IDs per generation.
 // phase 0 idle, 1 live, 2 draining; each issued ticket is R, W or retired X.
 const initial={gen:0,phase:0,tickets:[],retired:0};
 const key=JSON.stringify, actions=[];
 for(let gen=0;gen<=2;gen++)for(const op of ["begin","cancel","finish","read_loan","write_loan"])actions.push({gen,op});
 for(let gen=0;gen<=2;gen++)for(let id=1;id<=3;id++)for(const op of ["release","read","write"])actions.push({gen,id,op});
 function step(s,a){
  const n={...s,tickets:[...s.tickets]}, i=(a.id??0)-1;
  const retire=()=>{n.phase=0;n.retired++;};
  if(a.gen!==s.gen&&mut!=="generation")return [s,"deny"];
  if(a.op==="begin"){
   if(s.phase!==0||s.gen===2)return [s,"deny"];
   n.gen++;n.phase=1;n.tickets=[];return [n,"ok"];
  }
  if(!s.phase)return [s,"deny"];
  if(a.op==="release"){
   if(!["R","W"].includes(s.tickets[i])){
    if(mut==="duplicate"&&s.tickets[i]==="X"){const j=n.tickets.findIndex(t=>t!=="X");if(j<0)return [s,"deny"];n.tickets[j]="X";}
    else return [s,"deny"];
   }else n.tickets[i]="X";
   if(n.phase===2&&(!n.tickets.some(t=>t!=="X")||mut==="early"))retire();
   return [n,"ok"];
  }
  if(s.phase!==1&&mut!=="draining")return [s,"deny"];
  if(a.op==="cancel"||a.op==="finish"){
   if(s.tickets.some(t=>t!=="X"))n.phase=2;else retire();
   return [n,"ok"];
  }
  if(a.op==="read_loan"||a.op==="write_loan"){
   const w=a.op==="write_loan", live=s.tickets.filter(t=>t!=="X");
   if((w?live.length>0:live.includes("W"))&&mut!=="overlap")return [s,"deny"];
   if(n.tickets.length===3){if(mut!=="recycle")return [s,"deny"];const j=n.tickets.indexOf("X");if(j<0)return [s,"deny"];n.tickets[j]=w?"W":"R";return [n,`ticket:${j+1}`];}
   n.tickets.push(w?"W":"R");return [n,`ticket:${n.tickets.length}`];
  }
  if(a.op==="read"&&["R","W"].includes(s.tickets[i]))return [s,"ok"];
  if(a.op==="write"&&(s.tickets[i]==="W"||(mut==="readonly"&&s.tickets[i]==="R")))return [s,"ok"];
  return [s,"deny"];
 }
 function oracle(s,a){
  const expected={...s,tickets:[...s.tickets]};
  const readers=s.tickets.reduce((v,t,i)=>t==="R"?[...v,i+1]:v,[]);
  const writers=s.tickets.reduce((v,t,i)=>t==="W"?[...v,i+1]:v,[]);
  const ids=[...readers,...writers];
  if(a.gen!==s.gen)return [s,"deny"];
  switch(a.op){
   case "begin":if(s.phase===0&&s.gen<2)return [{gen:s.gen+1,phase:1,tickets:[],retired:s.retired},"ok"];break;
   case "release":if(s.phase!==0&&ids.includes(a.id)){
    expected.tickets[a.id-1]="X";
    if(s.phase===2&&ids.length===1){expected.phase=0;expected.retired++;}
    return [expected,"ok"];
   }break;
   case "cancel":case "finish":if(s.phase===1){expected.phase=ids.length?2:0;expected.retired+=ids.length?0:1;return [expected,"ok"];}break;
   case "read_loan":case "write_loan":{
    const w=a.op==="write_loan";
    if(s.phase===1&&s.tickets.length<3&&writers.length===0&&(!w||readers.length===0)){
     expected.tickets=[...s.tickets,w?"W":"R"];return [expected,`ticket:${expected.tickets.length}`];
    }break;
   }
   case "read":if(s.phase===1&&ids.includes(a.id))return [s,"ok"];break;
   case "write":if(s.phase===1&&writers.includes(a.id))return [s,"ok"];break;
  }
  return [s,"deny"];
 }
 const q=[{s:initial,trace:[]}],seen=new Set([key(initial)]),controls=new Set();let transitions=0;
 for(let i=0;i<q.length;i++){
  const {s,trace}=q[i];
  for(const a of actions){
   const [n,out]=step(s,a), [want,expected]=oracle(s,a);transitions++;
   const live=n.tickets.filter(t=>t!=="X"), old=s.tickets.filter(t=>t!=="X");
   if(key(n)!==key(want)||out!==expected||n.retired!==n.gen-(n.phase===0?0:1)||(n.phase===0&&live.length)||(n.phase===2&&!live.length)||(live.includes("W")&&live.length>1))return {mut,error:"oracle or invariant mismatch",trace:[...trace,a],out,expected};
   if(a.gen===s.gen){
    if(a.op==="read_loan"&&old.length===1&&old[0]==="R"&&out.startsWith("ticket"))controls.add("two_readers");
    if(a.op==="write_loan"&&old.includes("R")&&out==="deny")controls.add("writer_excluded");
    if(a.op==="write"&&s.phase===1&&s.tickets[a.id-1]==="R"&&out==="deny")controls.add("readonly");
    if(a.op==="release"&&s.phase===2&&old.length===2&&out==="ok")controls.add("partial_drain");
    if(a.op==="release"&&s.phase===2&&old.length===1&&out==="ok")controls.add("final_drain");
    if(a.op==="release"&&s.tickets[a.id-1]==="X"&&old.length&&out==="deny")controls.add("duplicate_with_live");
    if(a.op==="read_loan"&&s.phase===1&&s.tickets.length===3&&old.length===0&&out==="deny")controls.add("ticket_exhaustion");
    if(a.op==="read"&&s.phase===2&&s.tickets[a.id-1]==="R"&&out==="deny")controls.add("draining_denial");
   }
   if(a.gen===1&&s.gen===2&&a.op==="release"&&s.tickets[a.id-1]==="R"&&out==="deny")controls.add("stale_generation");
   if(!seen.has(key(n))){seen.add(key(n));q.push({s:n,trace:[...trace,a]});}
  }
 }
 return {mut,states:seen.size,transitions,controls:[...controls].sort()};
}
function run(){
 const base=explore(), required=["draining_denial","duplicate_with_live","final_drain","partial_drain","readonly","stale_generation","ticket_exhaustion","two_readers","writer_excluded"];
 if(base.error||JSON.stringify(base.controls)!==JSON.stringify(required))throw Error(JSON.stringify(base));
 const mutants=["generation","duplicate","early","draining","overlap","recycle","readonly"].map(explore);
 if(mutants.some(m=>!m.error))throw Error(JSON.stringify(mutants));
 return {classification:"HOST_ABSTRACT_ONLY; ALL_BACKENDS=NOT_EXECUTED",base,mutants};
}
console.log(JSON.stringify(run(),null,2));
