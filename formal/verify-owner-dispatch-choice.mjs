// Abstract immediate dispatch choice of Forge #986, not a proof of C++ refinement.
// Assumes actor-ready implies run_one succeeds; completion-ready means poll succeeds.
// Wait and asynchronous arrivals are deliberately outside this two-step abstraction.
function choose(s,mutant){
 if(!s.owner||s.nested||s.pumpBusy)return ["denied",s.prefer];
 if(!s.prefer&&s.actor)return ["actor",true];
 if(s.completion)return ["completion",mutant==="stuck-preference"?true:false];
 if(s.actor)return ["actor",true];
 if(s.drained)return ["drained",s.prefer];
 return ["idle",s.prefer];
}
function verify(mutant){
 let checks=0;
 for(let bits=0;bits<128;bits++){
  const [owner,nested,pumpBusy,prefer,actor,completion,drained]=Array.from({length:7},(_,i)=>!!(bits&(1<<i)));
  if(completion&&drained)continue;
  const s={owner,nested,pumpBusy,prefer,actor,completion,drained};
  let [kind,next]=choose(s,mutant);
  if(mutant==="early-drain"&&drained&&owner&&!nested&&!pumpBusy)kind="drained";
  if(mutant==="nested-admit"&&nested&&owner&&!pumpBusy&&completion)kind="completion";
  checks++;
  if(!owner||nested||pumpBusy){if(kind!=="denied")return {checks,witness:s};continue}
  if(actor||completion){if(kind!=="actor"&&kind!=="completion")return {checks,witness:s}}
  if(kind==="actor"&&(!actor||!next))return {checks,witness:s};
  if(kind==="completion"&&(!completion||next))return {checks,witness:s};
  if(kind==="drained"&&(!drained||actor||completion))return {checks,witness:s};
  if(actor&&completion){
   // Persistent readiness: completion throw still commits preference before callback.
   const second=choose({...s,prefer:next},mutant)[0];
   if(kind===second)return {checks,witness:s};
  }
 }
 return {checks,witness:null};
}
const modes=["correct","stuck-preference","early-drain","nested-admit"];
const results=modes.map(mode=>({mode,...verify(mode)}));
if(results[0].witness||results.slice(1).some(r=>!r.witness))throw Error("dispatch invariant");
console.log(JSON.stringify(results));
console.log("ATTO_OWNER_DISPATCH_CHOICE_PASS mutants=3");
