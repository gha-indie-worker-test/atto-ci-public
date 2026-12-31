// Finite lexical snapshot lifetime model: no production checker or runtime certification.
const result=(function snapshotRefinement(){
 const initial=[-2,0,3], args=[-1,0,4];
 const events=[...initial.map(v=>({op:"shadow",v})),{op:"unshadow"},...args.map(v=>({op:"call",v}))];
 function reference(capture,trace){
  let result=[],scope=[];
  for(const e of trace){
   if(e.op==="shadow"){scope.push(e.v);}
   else if(e.op==="unshadow"){if(!scope.length)return null;scope.pop();}
   else result.push(capture+e.v);
  }
  return result;
 }
 function lowered(capture,trace,mutation=""){
  let snapshot=capture,scope=[],result=[];
  for(const e of trace){
   if(e.op==="shadow"){scope.push(e.v);if(mutation==="update-snapshot")snapshot=e.v;}
   else if(e.op==="unshadow"){if(!scope.length)return null;scope.pop();}
   else {
    const value=mutation==="lookup-at-call"&&scope.length?scope[scope.length-1]:snapshot;
    result.push(value+e.v);
    if(mutation==="consume-on-call")snapshot=0;
   }
  }
  return result;
 }
 let checked=0,invalid=0,invocations=0;
 const mutants=new Map(["lookup-at-call","update-snapshot","consume-on-call"].map(n=>[n,null]));
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function walk(capture,trace,depth){
  const want=reference(capture,trace),got=lowered(capture,trace);
  if(!equal(want,got))throw Error("snapshot refinement mismatch");
  checked++;if(want===null)invalid++;else invocations+=want.length;
  for(const [m,c] of mutants)if(c===null){const actual=lowered(capture,trace,m);if(!equal(want,actual))mutants.set(m,{capture,trace,want,actual});}
  if(depth===0)return;
  for(const e of events)walk(capture,[...trace,e],depth-1);
 }
 for(const c of initial)walk(c,[],6);
 if([...mutants.values()].some(x=>!x))throw Error("undetected mutation");
 return {checked,invalid,valid:checked-invalid,invocations,mutants:[...mutants].map(([rule,witness])=>({rule,witness}))};
})();
console.log(JSON.stringify(result,null,2));
