// Bounded continuation identity and multi-child retirement model.
// Run: node tests/pipeline-continuation-generation-model-v1.mjs
function verifyContinuationGenerations() {
 // Two incarnations of one physical slot, two waits per incarnation, two child loans.
 // Abstract atomic steps; no fairness, memory-order or production claim.
 const initial={g:0,e:0,phase:"wait",loans:3,cause:null,cleanups:0,resumes:0};
 const bit=(g,e)=>1<<(g*2+e);
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function events(s){
  const a=[{k:"cancel"},{k:"advance"},{k:"cleanup"},{k:"reclaim"},{k:"reuse"}];
  for(let g=0;g<=s.g;g++){
   for(let e=0;e<2;e++)if(g<s.g||e<=s.e)a.push({k:"complete",g,e});
   for(let i=0;i<2;i++)a.push({k:"ack",g,i});
  }
  return a;
 }
 function step(s,a,mut){
  const sameG=a.g===s.g,sameE=a.e===s.e;
  const no={state:s,admitted:false};
  const move=state=>({state,admitted:false});
  switch(a.k){
   case "complete":
    if((s.phase==="wait"||mut==="resume-draining"&&s.phase==="drain"||mut==="duplicate"&&s.phase==="ready")&&(sameG||mut==="ignore-generation")&&(sameE||mut==="ignore-epoch"))
     return {state:{...s,phase:"ready",resumes:s.resumes|bit(s.g,s.e)},admitted:true};
    break;
   case "ack":
    if((sameG||mut==="stale-child-ack")&&["wait","ready","drain"].includes(s.phase))return move({...s,loans:s.loans&~(1<<a.i)});
    break;
   case "advance":
    if(s.phase==="ready")return move(s.e===0?{...s,e:1,phase:"wait"}:{...s,phase:"drain",cause:"return"});
    break;
   case "cancel":
    if(s.phase==="wait"||s.phase==="ready")return move({...s,phase:"drain",cause:"cancel"});
    break;
   case "cleanup":
    if(s.phase==="drain"&&s.loans===0)return move({...s,phase:"clean",cleanups:s.cleanups|1<<s.g});
    break;
   case "reclaim":
    if(s.phase==="clean"||mut==="early-reclaim"&&s.phase==="drain")return move({...s,phase:"retired"});
    break;
   case "reuse":
    if(s.phase==="retired"&&s.g===0)return move({...s,g:1,e:0,phase:"wait",loans:3,cause:null});
    break;
  }
  return no;
 }
 // Independent observer sees admission even for idempotent state writes; it has
 // no mutation parameter and never infers side effects from state equality.
 function violation(s,a,out){
  const t=out.state;
  const expected=a.k==="complete"&&s.phase==="wait"&&a.g===s.g&&a.e===s.e;
  if(out.admitted!==expected)return "completion admission mismatch";
  if(a.k==="ack"&&a.g!==s.g&&t.loans!==s.loans)return "stale acknowledgement retired current loan";
  if(t.phase==="retired"&&(t.loans!==0||!(t.cleanups&1<<t.g)))return "retired before child quiescence and cleanup";
  if(t.phase==="ready"&&t.cause!==null)return "resumed committed exit";
  if(t.phase==="ready"&&!(t.resumes&bit(t.g,t.e)))return "missing current resume";
  if(a.k==="reuse"&&!eq(s,t)&&(s.loans!==0||!(s.cleanups&1<<s.g)))return "reused live frame";
  if((s.cleanups&~t.cleanups)!==0||(s.resumes&~t.resumes)!==0)return "history regressed";
  return null;
 }
 function explore(mut){
  const q=[[initial,[]]],seen=new Set(),ends=new Set();
  let at=0,transitions=0,ignored=0;
  while(at<q.length){
   const [s,tr]=q[at++],k=JSON.stringify(s);
   if(seen.has(k))continue;seen.add(k);
   if(s.phase==="retired"&&s.g===1)ends.add(s.cause);
   let progress=false;
   for(const a of events(s)){
    const out=step(s,a,mut),t=out.state;transitions++;
    const v=violation(s,a,out);
    if(v)return {states:seen.size,transitions,violation:v,trace:[...tr,a]};
    if(eq(s,t)){ignored++;continue;}
    progress=true;q.push([t,[...tr,a]]);
   }
   if(!progress&&!(s.phase==="retired"&&s.g===1))throw Error("unexpected dead end "+k);
  }
  if(ends.size!==2)throw Error("missing outcomes");
  return {states:seen.size,transitions,ignored,terminal:[...ends].sort(),violation:null};
 }
 const baseline=explore("");if(baseline.violation)throw Error(JSON.stringify(baseline));
 const mutants={};for(const m of ["ignore-generation","ignore-epoch","duplicate","resume-draining","stale-child-ack","early-reclaim"]){mutants[m]=explore(m);if(!mutants[m].violation)throw Error("undetected "+m);}
 return {baseline,mutants};
}
console.log(JSON.stringify(verifyContinuationGenerations(),null,2));
