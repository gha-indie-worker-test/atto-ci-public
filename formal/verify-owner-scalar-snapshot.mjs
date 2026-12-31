// Trusted host scalar snapshot model. A scratch reference is NOT a ticket.
// One slot, terminal generation 3; copied scalars do not change on reuse.
function explore(mode) {
 const start={g:0,phase:"F",scratch:0,saved:0,sealed:false};
 const q=[{s:start,path:[]}],seen=new Set([JSON.stringify(start)]);let edges=0,denied=0;
 const actions=["reserve","snapshot","complete","cancel","dispatch","return","seal","foreign","default"];
 for(let i=0;i<q.length;i++){
  const {s,path}=q[i];
  for(const a of actions){
   const n={...s};let accepted=false;
   const canReserve=!s.sealed&&s.phase==="F"&&s.g<3;
   if(a==="reserve"){
    if(canReserve){n.g++;n.phase="R";n.scratch=n.g;accepted=true;}
    else if(mode==="overwrite-on-failure")n.scratch=0;
    if(mode==="reuse-alias"&&accepted&&n.saved!==0)n.saved=n.scratch;
   }
   if(a==="snapshot"){n.saved=s.scratch;accepted=true;}
   if(a==="complete"||a==="cancel"||a==="foreign"||a==="default"){
    const generation=a==="default"?0:s.saved;
    const samePump=a!=="foreign";
    accepted=s.phase==="R"&&generation!==0&&(samePump||mode==="foreign-accept")&&
     (generation===s.g||mode==="ignore-generation");
    if(accepted)n.phase=a==="cancel"?"F":"Q";
   }
   if(a==="dispatch"&&s.phase==="Q"){n.phase="A";accepted=true;}
   if(a==="return"&&s.phase==="A"){n.phase="F";accepted=true;}
   if(a==="seal"){n.sealed=true;accepted=true;}
   if(!accepted)denied++;
   edges++;
   const unchanged=JSON.stringify(n)===JSON.stringify(s);
   const settle=a==="complete"||a==="cancel"||a==="foreign"||a==="default";
   const valid=s.phase==="R"&&s.saved!==0&&s.saved===s.g&&(a==="complete"||a==="cancel");
   const ok=n.g>=s.g&&n.g<=3
    &&(a==="snapshot"||n.saved===s.saved)
    &&(a!=="reserve"||canReserve||unchanged)
    &&(!settle||accepted===valid)
    &&(accepted||unchanged)
    &&(a!=="reserve"||!accepted||(n.scratch===n.g&&n.g===s.g+1));
   if(!ok)return {mode,states:seen.size,edges,denied,witness:[...path,a],state:n};
   const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push({s:n,path:[...path,a]})}
  }
 }
 return {mode,states:seen.size,edges,denied,witness:null};
}
const results=["correct","overwrite-on-failure","reuse-alias","foreign-accept","ignore-generation"].map(explore);
if(results[0].witness||results.slice(1).some(x=>!x.witness))throw Error("scalar snapshot model");
console.log(JSON.stringify(results));
console.log("ATTO_OWNER_SCALAR_SNAPSHOT_PASS mutants=4");
