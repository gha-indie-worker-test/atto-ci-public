// SOURCE_FREE_MODEL_ONLY: one lexical frame, bounded record patterns, nonthrowing handlers.
function verifyMixedCleanup(){
 const assert=(b,m)=>{if(!b)throw Error(m)};
 const kinds=["D","R","A"]; // defer, declining recover, accepting recover
 const routes=["return","caught_throw","unhandled_throw","raise","panic","cancel","overflow"];
 const recoverable=r=>r==="unhandled_throw"||r==="raise";
 function execute(pattern,route,pin,mut){
  const records=pattern.map((kind,i)=>({kind,i,live:true,invoked:false}));
  let frame=true,held=pin,accepted=false,trace=[],drops=0,early=false;
  const check=()=>assert(frame||(!held&&records.every(r=>!r.live)),"physical retirement before quiescence");
  function invoke(r){assert(frame&&r.live&&!r.invoked,"invalid invocation");r.invoked=true;trace.push("invoke:"+r.i)}
  function drop(r){assert(frame&&r.live,"invalid destruction");r.live=false;drops++;trace.push("drop:"+r.i)}
  function visit(r){
   if(r.kind==="D")invoke(r);
   else if((recoverable(route)||mut==="panic"&&route==="panic")&&(!accepted||mut==="older")){
    assert(records.every(x=>x.kind!=="D"||!x.live),"recover before defer");
    invoke(r);if(r.kind==="A")accepted=true;
   }
   drop(r);
   if(mut==="early"&&!early){frame=false;early=true;check()}
  }
  const rev=[...records].reverse();
  const order=mut==="mixed"?rev:[...rev.filter(r=>r.kind==="D"),...rev.filter(r=>r.kind!=="D")];
  for(const r of order){if(mut==="skipdrop"&&r.kind!=="D"&&!recoverable(route))continue;visit(r)}
  assert(drops===records.length,"capture destruction missing");
  if(mut==="pin"&&held){frame=false;check()}
  if(held){trace.push("retain");assert(frame,"lost pinned frame");held=false;trace.push("ack")}
  assert(frame,"duplicate retirement");frame=false;check();trace.push("retire");
  trace.push(accepted?"fallback":route);return trace;
 }
 function oracle(p,route,pin){
  const idx=p.map((_,i)=>i).reverse();
  const ds=idx.filter(i=>p[i]==="D"),rs=idx.filter(i=>p[i]!=="D");
  const first=recoverable(route)?rs.findIndex(i=>p[i]==="A"):-1;
  const tr=ds.flatMap(i=>["invoke:"+i,"drop:"+i]);
  for(let j=0;j<rs.length;j++){let i=rs[j];if(recoverable(route)&&(first<0||j<=first))tr.push("invoke:"+i);tr.push("drop:"+i)}
  if(pin)tr.push("retain","ack");tr.push("retire",first>=0?"fallback":route);return tr;
 }
 let cases=0,events=0,mixed=0,pinned=0,accepted=0;const mutants={};
 for(let n=0;n<=6;n++)for(let m=0;m<3**n;m++){
  let k=m;const p=Array.from({length:n},()=>{let v=k%3;k=Math.floor(k/3);return kinds[v]});
  for(const route of routes)for(const pin of [false,true]){
   const expected=oracle(p,route,pin),actual=execute(p,route,pin,null);
   assert(JSON.stringify(actual)===JSON.stringify(expected),"trace mismatch");
   cases++;events+=actual.length;if(p.includes("D")&&p.some(x=>x!=="D"))mixed++;if(pin)pinned++;if(actual.at(-1)==="fallback")accepted++;
   for(const mut of ["mixed","panic","older","skipdrop","early","pin"]){if(mutants[mut])continue;try{assert(JSON.stringify(execute(p,route,pin,mut))===JSON.stringify(expected),"trace mismatch")}catch(e){mutants[mut]={reason:e.message,pattern:p.join(""),route,pin}}}
  }
 }
 assert(Object.keys(mutants).length===6&&mixed&&pinned&&accepted,"vacuous");
 return {cases,events,mixed,pinned,accepted,mutants};
}
console.log(JSON.stringify(verifyMixedCleanup(),null,2));
