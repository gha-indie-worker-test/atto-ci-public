// Bounded abstract model; not a compiler/runtime refinement proof.
function qualify(){
 const clone=s=>JSON.parse(JSON.stringify(s)), key=JSON.stringify;
 const start={g:0,p:"run",r:[],route:null,heap:0,lease:true};
 const assert=(b,m)=>{if(!b)throw Error(m)};
 function next(s,bug){
  const out=[];const emit=(label,fn)=>{const t=clone(s);fn(t);out.push([label,t])};
  const partial=s.r.findIndex(r=>r.status==="partial");
  if(s.p==="run"){
   if(partial<0){
    if(s.r.length<2)for(const kind of ["D","R"])emit("reserve "+kind,t=>t.r.push({kind,status:"partial",init:0,called:0,dropped:0}));
    else if(bug==="heap")emit("overflow",t=>t.heap++);
    emit("park",t=>{t.p="park";t.lease=false});
    for(const route of ["success","raise","panic","cancel","throw"])emit("exit "+route,t=>{t.p=route==="throw"?"search":"unwind";t.route=route});
   }else{
    const r=s.r[partial];
    if(r.init<2)emit("capture",t=>t.r[partial].init++);
    if(r.init===2||bug==="partial")emit("publish",t=>t.r[partial].status="active");
    emit("rollback",t=>t.r.pop());
   }
  }
  if(s.p==="park"){
   emit("resume",t=>{t.p="run";t.lease=true});
   emit("cancel",t=>{t.p="unwind";t.route="cancel";t.lease=true});
  }
  if(s.p==="search")for(const route of ["catch","raise"])emit("resolve "+route,t=>{t.p="unwind";t.route=route});
  if(s.p==="unwind"){
   const ids=s.r.map((_,i)=>i);
   const inFlight=ids.find(i=>["invoked","skipped"].includes(s.r[i].status));
   if(inFlight!==undefined)emit("drop "+inFlight,t=>{t.r[inFlight].dropped++;t.r[inFlight].status="done"});
   else{
    const ds=ids.filter(i=>s.r[i].kind==="D"&&s.r[i].status==="active");
    const rs=ids.filter(i=>s.r[i].kind==="R"&&s.r[i].status==="active");
    if(ds.length){
     const i=bug==="fifo"?ds[0]:ds.at(-1);
     emit("call "+i,t=>{t.r[i].called++;t.r[i].status="invoked"});
    }else if(rs.length){
     const i=rs.at(-1);
     if(s.route==="raise"||(bug==="panic"&&s.route==="panic"))emit("call "+i,t=>{t.r[i].called++;t.r[i].status="invoked";t.route="recovered"});
     else emit("skip "+i,t=>t.r[i].status="skipped");
    }else emit("finish",t=>{t.p="retained";t.lease=false});
   }
   if(bug==="early")emit("finish",t=>{t.p="retained";t.lease=false});
  }
  if(s.p==="retained")emit("retire",t=>t.p="free");
  if(s.p==="free"&&s.g===0)emit("reuse",t=>{t.g++;t.p="run";t.route=null;t.r=[];t.lease=true});
  if(s.g===1&&bug==="stale"&&s.p==="run")emit("stale release",t=>{t.p="free";t.lease=false});
  return out;
 }
 function invariant(s){
  assert(s.heap===0,"no heap fallback");
  assert(s.r.length<=2,"capacity");
  assert(s.lease===["run","search","unwind"].includes(s.p),"carrier lease");
  for(const r of s.r){
   assert(r.init>=0&&r.init<=2,"init bound");
   assert(r.status==="partial"||r.init===2,"publication before full initialization");
   assert(r.called<=1&&r.dropped<=1,"one shot");
   assert((r.status==="done")===(r.dropped===1),"drop ledger");
  }
  if(["retained","free"].includes(s.p))assert(s.r.every(r=>r.status==="done"),"early retirement");
 }
 function edge(s,label,t){
  if(label.startsWith("call ")){
   const i=Number(label.slice(5)),r=s.r[i];
   assert(s.p==="unwind"&&r.status==="active","eligible call");
   if(r.kind==="D")assert(s.r.every((x,j)=>j<=i||x.kind!=="D"||x.status!=="active"),"defer LIFO");
   else {
    assert(s.route==="raise","recover only raise");
    assert(s.r.every(x=>x.kind!=="D"||x.status==="done"),"defer before recover");
   }
  }
  assert(label!=="stale release","generation fence");
  if(label==="retire")assert(s.p==="retained"&&!s.lease,"retire without carrier");
  if(label==="rollback")assert(t.r.length===s.r.length-1&&key(t.r)===key(s.r.slice(0,-1)),"rollback preserves committed records");
  if(s.p==="search")assert(key(t.r)===key(s.r),"catch search before cleanup");
 }
 function explore(bug){
  const todo=[start],seen=new Set([key(start)]);let transitions=0,completed=0,rollback=0,recovered=0;
  for(let i=0;i<todo.length;i++){
   const s=todo[i];invariant(s);
   if(s.p==="free")completed++;
   if(s.route==="recovered")recovered++;
   for(const [label,t] of next(s,bug)){transitions++;edge(s,label,t);invariant(t);if(label==="rollback")rollback++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}}
  }
  return {states:seen.size,transitions,completed,rollback,recovered};
 }
 const base=explore(null);assert(base.completed>0&&base.rollback>0&&base.recovered>0,"vacuous model");
 const mutants={};for(const bug of ["heap","partial","fifo","panic","early","stale"]){try{explore(bug)}catch(e){mutants[bug]=e.message}assert(mutants[bug],"undetected mutation "+bug)}
 return {base,mutants};
}
console.log(JSON.stringify(qualify(), null, 2));
