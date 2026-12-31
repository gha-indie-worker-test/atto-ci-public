// Abstract reference only; no compiler guest, actual resource destruction,
// suspension, or source-to-runtime refinement claim.
// Diagnostic capacity/order models admission of losing causes, not a wire ABI.
// Run: node --test tests/exception-cleanup-route-reference.test.mjs
function verify() {
  const rank = {success:0,throw:1,raise:2,panic:3,cancel:4,fatal:5};
  const kinds=Object.keys(rank), normalize=k=>k==="throw"||k==="raise"?"panic":k;
  function step(initial, callbacks, cap, destination, mutant=""){
    let primary={id:0,kind:initial,origin:initial};
    const suppressed=[],trace=[];let overflow=0;
    const record=x=>{if(x.kind==="success")return;if(suppressed.length<cap||mutant==="unbounded")suppressed.push(x);else overflow++;};
    for(let i=callbacks.length-1;i>=0;--i){
      trace.push(i+1);const origin=callbacks[i];if(origin==="success")continue;
      const kind=mutant==="no_conversion"?origin:normalize(origin),x={id:i+1,kind,origin};
      if(rank[kind]>rank[primary.kind]||(mutant==="last_equal"&&rank[kind]===rank[primary.kind])){record(primary);primary=x;}else record(x);
      if(mutant==="skip_remaining"&&kind==="panic")break;
    }
    let route="terminal";
    if(primary.kind==="success")route="return";
    else if(primary.kind==="throw"&&destination!=="none")route=destination;
    else if(primary.kind==="throw"||primary.kind==="raise")route="recover";
    if(mutant==="stale_route"&&initial==="throw"&&destination!=="none")route=destination;
    return {primary,suppressed,overflow,trace,route};
  }
  // Independent batch oracle: first maximum of the immutable event list,
  // then derive diagnostic admission times from prefix maxima.
  function oracle(initial,callbacks,cap,destination){
    const ordered=[{id:0,kind:initial,origin:initial},...callbacks.map((origin,i)=>({id:i+1,kind:origin==="throw"||origin==="raise"?"panic":origin,origin})).reverse()];
    const failures=ordered.filter(x=>x.kind!=="success");
    const primary=failures.reduce((a,b)=>rank[b.kind]>rank[a.kind]?b:a,ordered[0]);
    const losers=failures.filter(x=>x!==primary);
    const admission=losers.map(x=>{
      const at=ordered.indexOf(x);
      if(ordered.slice(0,at).some(y=>rank[y.kind]>=rank[x.kind]))return {x,at};
      return {x,at:ordered.findIndex((y,j)=>j>at&&rank[y.kind]>rank[x.kind])};
    }).sort((a,b)=>a.at-b.at).map(x=>x.x);
    const route=primary.kind==="success"?"return":primary.kind==="throw"?(destination==="none"?"recover":destination):primary.kind==="raise"?"recover":"terminal";
    return {primary,suppressed:admission.slice(0,cap),overflow:Math.max(0,losers.length-cap),trace:ordered.slice(1).map(x=>x.id),route};
  }
  function* words(n){if(n===0){yield [];return;}for(const w of words(n-1))for(const k of ["success","throw","raise","panic"])yield [...w,k];}
  const mutations=["no_conversion","last_equal","skip_remaining","unbounded","stale_route"],detected=Object.fromEntries(mutations.map(k=>[k,0]));
  let cases=0;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // Fatal is intentionally NOT an input here: cleanup cannot be promised
  // after corrupt-VM termination. Cancellation assumes safe cleanup.
  for(let n=0;n<=4;n++)for(const callbacks of words(n))for(const initial of kinds.filter(k=>k!=="fatal"))for(const cap of [0,1,2,4])for(const destination of ["none","catch","trap"]){
    const want=oracle(initial,callbacks,cap,destination),actual=step(initial,callbacks,cap,destination);
    if(!equal(actual,want))throw Error(JSON.stringify({initial,callbacks,cap,destination,actual,want}));
    cases++;for(const m of mutations)if(!equal(step(initial,callbacks,cap,destination,m),want))detected[m]++;
  }
  for(const [m,count] of Object.entries(detected))if(count===0)throw Error("undetected mutant "+m);
  return {cases,detected};
}
console.log(JSON.stringify(verify()));
