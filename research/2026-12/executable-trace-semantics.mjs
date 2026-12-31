// Research prototype; NOT normative or guest evidence.
// SpecTec (PLDI 2024), https://doi.org/10.1145/3656440
// F-COMPILER proof plan: model only, no source grammar or real actor semantics.
// Independent denotation plus composition checks, no replacement for existing actor trace models.
function test(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const alphabet=[{kind:"emit",value:0},{kind:"emit",value:1},{kind:"value",value:0},{kind:"value",value:1},{kind:"stop"}];
 const start={halted:false,trace:[],value:null,outcome:null};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function step(state,event){
  if(state.halted)return state;
  switch(event.kind){
   case "emit":return {...state,trace:[...state.trace,event.value]};
   case "stop":return {...state,halted:true,outcome:"stop"};
   case "value":return {...state,value:event.value};
   default:throw Error("unknown event");
  }
 }
 const run=(s,events)=>events.reduce(step,s);
 // Independent denotation: truncate at the first stop, project observable
 // emissions, and select the last assignment. No calls to step or run.
 function reference(events){
  const stop=events.findIndex(e=>e.kind==="stop");
  const prefix=stop<0?events:events.slice(0,stop);
  const values=prefix.filter(e=>e.kind==="value");
  return {halted:stop>=0,trace:prefix.filter(e=>e.kind==="emit").map(e=>e.value),
          value:values.length?values[values.length-1].value:null,outcome:stop>=0?"stop":null};
 }
 let frontier=[[]],histories=0,splits=0,stopped=0;
 for(let depth=0;depth<=6;depth++){
  const next=[];
  for(const w of frontier){
   const expected=reference(w),actual=run(start,w);
   assert(eq(actual,expected),"independent denotation");
   if(expected.halted)stopped++;
   histories++;
   for(let k=0;k<=w.length;k++){
    assert(eq(run(run(start,w.slice(0,k)),w.slice(k)),expected),"composition");
    splits++;
   }
   if(depth<6)for(const e of alphabet)next.push([...w,e]);
  }
  frontier=next;
 }
 assert(histories===19531,"history census");
 assert(stopped>0&&stopped<histories,"stop controls");
 const w=[alphabet[0],alphabet[4],alphabet[1],alphabet[3]];
 const ignoringStop={halted:true,trace:[0,1],value:1,outcome:"stop"};
 assert(!eq(reference(w),ignoringStop),"reject post-stop observation mutation");
 assert(!eq(reference([alphabet[0],alphabet[1]]),reference([alphabet[1],alphabet[0]])),"ordered trace control");
 let rejected=false;try{run(start,[{kind:"unknown"}])}catch{rejected=true}assert(rejected,"unknown rejection");
 return {histories,splits,stopped,scope:"five-event abstract alphabet, length <=6; no normative syntax, compiler or guest"};
}
console.log(JSON.stringify(test()));
