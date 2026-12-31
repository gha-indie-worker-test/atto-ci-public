// Exhaustive finite shape/admission refinement; abstract constexpr results, not compiler execution.
const labels=["x","X","x-y","é","e\u0301",""];
const items=[...labels.flatMap(key=>["literal","capture","computed","interpolated"].map(role=>({key,role,known:true}))),{key:"x",role:"computed",known:false},{key:"x",role:"interpolated",known:false}];
const valid=k=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(k);
function reference(xs,normal){
  const keys=xs.map(x=>x.key);
  return xs.every(x=>x.known&&(!normal||valid(x.key)))&&new Set(keys).size===keys.length?keys.map((k,i)=>[k,i]):null;
}
function lower(xs,normal,mutant=false){
  const seen=new Set();
  for(const x of xs){
    if(!x.known||normal&&!valid(x.key)||(!mutant&&seen.has(x.key)))return {result:null,trace:[]};
    seen.add(x.key);
  }
  const fields=new Map(),trace=[];
  for(const [i,x] of xs.entries()){fields.set(x.key,i);trace.push(i);}
  return {result:[...fields],trace};
}
let cases=0,accepted=0,rejected=0,mutations=0;
function visit(xs,depth){
  for(const normal of [false,true]){
    const want=reference(xs,normal),got=lower(xs,normal);
    if(JSON.stringify(want)!==JSON.stringify(got.result))throw Error("shape mismatch");
    if(want===null){rejected++;if(got.trace.length)throw Error("invalid shape evaluated");}
    else {accepted++;if(got.trace.join(",")!==xs.map((_,i)=>i).join(","))throw Error("evaluation order");}
    if(JSON.stringify(lower(xs,normal,true).result)!==JSON.stringify(want))mutations++;
    cases++;
  }
  if(depth)for(const item of items)visit([...xs,item],depth-1);
}
visit([],3);
if(!mutations)throw Error("missing negative control");
console.log(JSON.stringify({cases,accepted,rejected,duplicateGuardMutationWitnesses:mutations}));
