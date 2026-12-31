// Bounded nominal classification reference; does not resolve actual compiler symbols.
function verify(){
 const kinds=["affinity","bool","parallelism","taskPolicy","actorPolicy","other","unresolved"];
 const fields=["affinity","telemetry","max_parallelism"];
 const relation={affinity:"affinity",telemetry:"bool",max_parallelism:"parallelism"};
 const mutants={structuralCoercion:0,wrongTargetPolicy:0,actorOnly:0,duplicate:0,unresolved:0};
 let cases=0,accepted=0;
 function candidate(actor,entries,named,mutation=""){
  if(named!==null)return named===(actor?"actorPolicy":"taskPolicy")||
   mutation==="wrongTargetPolicy"&&named===(actor?"taskPolicy":"actorPolicy")||
   mutation==="structuralCoercion"&&named==="other"||
   mutation==="unresolved"&&named==="unresolved";
  const seen=new Set();
  for(const [f,k] of entries){
   if(!actor&&f==="max_parallelism"&&mutation!=="actorOnly")return false;
   if(seen.has(f)&&mutation!=="duplicate")return false;
   seen.add(f);
   if(k!==relation[f]&&!(mutation==="structuralCoercion"&&k==="other")&&!(mutation==="unresolved"&&k==="unresolved"))return false;
  }
  return true;
 }
 function test(actor,entries,named){
  cases++;
  const allowed=named!==null?named===(actor?"actorPolicy":"taskPolicy"):
    new Set(entries.map(x=>x[0])).size===entries.length &&
    entries.every(([f,k])=>(actor||f!=="max_parallelism")&&
       ((f==="affinity"&&k==="affinity")||(f==="telemetry"&&k==="bool")||(f==="max_parallelism"&&k==="parallelism")));
  const actual=candidate(actor,entries,named);
  if(actual!==allowed)throw Error("type relation mismatch");
  if(actual)accepted++;
  for(const m of Object.keys(mutants))if(candidate(actor,entries,named,m)!==allowed)mutants[m]++;
 }
 for(const actor of [false,true]){
  for(const k of kinds)test(actor,[],k);
  function visit(entries){test(actor,entries,null);if(entries.length<3)for(const f of fields)for(const k of kinds)visit([...entries,[f,k]])}
  visit([]);
 }
 for(const n of Object.values(mutants))if(!n)throw Error("undetected mutation");
 return {cases,accepted,denied:cases-accepted,mutants};
}
console.log(JSON.stringify(verify()));
