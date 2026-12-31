// Bounded two-context interleaving reference, not runtime refinement.
function qualify(){
 const ck=(b,m)=>{if(!b)throw Error(m)}, copy=s=>JSON.parse(JSON.stringify(s)), key=JSON.stringify;
 const fresh=(g=0)=>({g,p:"run",carrier:true,pin:false,rec:"empty",loan:false,resource:"live",init:0,drop:0,called:0,route:null});
 const initial=[fresh(),fresh()];
 function steps(s,bug){
  const out=[];
  for(let i=0;i<2;i++){
   const c=s[i], emit=(op,fn,j=i)=>{const t=copy(s);fn(t[j],t);out.push({i,j,op,t})};
   if(c.p==="run"){
    if(c.rec==="empty")emit("reserve",x=>x.rec="partial");
    if(c.rec==="partial"){
     if(c.init<2)emit("init",x=>{x.init++;if(x.init===1)x.loan=true});
     if(c.init===2)emit("publish",x=>x.rec="active");
     emit("rollback",x=>{x.drop=x.init-(bug==="leak"&&x.init>0?1:0);x.loan=false;x.rec="disposed"});
    }
    if(c.rec!=="partial"){
     emit("park",x=>{x.p="park";x.carrier=false;x.pin=true});
     for(const route of ["raise","catch","panic","cancel","success"])emit("exit",x=>{x.p="unwind";x.route=route});
    }
   }
   if(c.p==="park"){
    emit("resume",x=>{x.p="run";x.carrier=true;x.pin=false});
    emit("cancel",x=>{x.p="unwind";x.route="cancel";x.carrier=true});
    if(bug==="cross")emit("resume",x=>{x.p="run";x.carrier=true;x.pin=false},1-i);
   }
   if(c.p==="unwind"){
    if(c.resource==="live"&&(!c.loan||bug==="dangling"))emit("owner-drop",x=>x.resource="dropped");
    if(c.rec==="active")emit(c.route==="raise"?"invoke":"skip",x=>{x.called+=c.route==="raise"?1:0;x.rec="selected"});
    if(c.rec==="selected")emit("dispose",x=>{x.drop=x.init;x.loan=false;x.rec="disposed"});
    if(["empty","disposed"].includes(c.rec)&&c.resource==="dropped")emit("retained",x=>{x.p="retained";x.carrier=false});
   }
   if(c.pin&&["unwind","retained"].includes(c.p))emit("ack",x=>x.pin=false);
   if(c.p==="retained"&&(!c.pin||bug==="pin"))emit("free",x=>x.p="free");
   if(c.p==="free"&&c.g===0)emit("reuse",(x,t)=>{t[i]=fresh(1)});
   if(c.g===1&&c.p==="run"&&bug==="stale")emit("stale-ack",x=>x.pin=false);
  }
  return out;
 }
 function inv(s){
  for(const c of s){
   ck(c.carrier===["run","unwind"].includes(c.p),"carrier ownership");
   ck(!c.loan||c.resource==="live","live borrowed resource");
   ck(c.init>=0&&c.init<=2&&c.drop>=0&&c.drop<=c.init,"capture accounting");
   ck(c.rec!=="active"||c.init===2,"complete activation");
   ck(c.rec!=="disposed"||c.drop===c.init&&!c.loan,"partial or committed capture destruction");
   ck(c.called<=1,"one-shot recovery");
   ck(c.called===0||c.route==="raise","recovery route");
   ck(c.p!=="free"||!c.pin&&!c.loan&&c.resource==="dropped"&&["empty","disposed"].includes(c.rec),"retirement quiescence");
  }
 }
 function explore(bug){
  const queue=[initial],seen=new Set([key(initial)]);let edges=0,interleaved=0,retainedPins=0,reuse=0,rollback=0,invoked=0;
  for(let k=0;k<queue.length;k++){
   const s=queue[k];inv(s);
   if(s.every(c=>c.loan))interleaved++;
   if(s.some(c=>c.p==="retained"&&c.pin))retainedPins++;
   for(const {i,j,op,t} of steps(s,bug)){
    edges++;ck(i===j&&key(s[1-i])===key(t[1-i]),"cross-context mutation");
    ck(op!=="stale-ack","stale generation authority");
    if(op==="invoke"){ck(s[i].loan&&s[i].resource==="live","recovery borrow validity");invoked++}
    if(op==="reuse")reuse++;if(op==="rollback")rollback++;
    inv(t);const h=key(t);if(!seen.has(h)){seen.add(h);queue.push(t)}
   }
  }
  return {states:seen.size,edges,interleaved,retainedPins,reuse,rollback,invoked};
 }
 const base=explore(null);ck(Object.values(base).every(x=>x>0),"nonvacuity");
 const mutants={};for(const m of ["leak","cross","dangling","pin","stale"]){try{explore(m)}catch(e){mutants[m]=e.message}ck(mutants[m],"undetected "+m)}
 return {base,mutants};
}
console.log(JSON.stringify(qualify(), null, 2));
