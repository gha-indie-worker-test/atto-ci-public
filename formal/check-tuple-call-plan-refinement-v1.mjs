// Bounded reference-model check: three fixed parameter slots int, Tuple[int,int], int.
// Not compiler execution, ownership/allocator proof or normative general named-call grammar.
// Pure scalar values and abstract observable operand events; one optional failure.
function verify(){
 const types=["int","tuple","int"],names=["a","b","c"],choices=[null,...names,"unknown"].flatMap(label=>types.slice(0,2).map(kind=>({label,kind})));
 const mutants=["abi-order","repeat-operand","flatten-tuple","early-call","duplicate-label","wrong-type","positional-after-named"];
 const killed=Object.fromEntries(mutants.map(x=>[x,0]));
 const value=(kind,i)=>kind==="int"?17+i:[31+i,71+i];
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 // Reference: resolve bindings declaratively, then evaluate the complete source list.
 function reference(args,fail){
  const bindings=[];let named=false;
  for(let i=0;i<args.length;i++){
   const a=args[i];let slot;
   if(a.label===null){if(named)return {ok:false,trace:[]};slot=i;}
   else{named=true;slot=names.indexOf(a.label);}
   if(slot<0||slot>=names.length||bindings.some(x=>x.slot===slot)||types[slot]!==a.kind)return {ok:false,trace:[]};
   bindings.push({slot,index:i});
  }
  if(bindings.length!==names.length)return {ok:false,trace:[]};
  const trace=[],vals=[];
  for(let i=0;i<args.length;i++){trace.push(["eval",i]);if(i===fail)return {ok:false,trace};vals.push(value(args[i].kind,i));}
  const parameters=names.map((_,s)=>vals[bindings.find(b=>b.slot===s).index]);
  trace.push(["call",parameters]);return {ok:true,trace};
 }
 // Lowered profile: compile an independent source-index-to-ABI-slot plan.
 function lowered(args,fail,mutation=""){
  const plan=[],used=[false,false,false];let named=false;
  if(args.length!==names.length)return {ok:false,trace:[]};
  for(let i=0;i<args.length;i++){
   const a=args[i];let slot=a.label===null?i:names.indexOf(a.label);
   if(a.label===null&&named&&mutation!=="positional-after-named")return {ok:false,trace:[]};
   if(a.label!==null)named=true;
   if(slot<0||slot>=3||(used[slot]&&mutation!=="duplicate-label")||(types[slot]!==a.kind&&mutation!=="wrong-type"))return {ok:false,trace:[]};
   used[slot]=true;plan.push({slot,i});
  }
  if(!used.every(Boolean)&&mutation!=="duplicate-label")return {ok:false,trace:[]};
  const trace=[],slots=[null,null,null];
  const order=mutation==="abi-order"?plan.slice().sort((a,b)=>a.slot-b.slot):plan;
  for(const {slot,i} of order){
   trace.push(["eval",i]);if(i===fail)return {ok:false,trace};
   const v=value(args[i].kind,i);slots[slot]=v;
   if(mutation==="repeat-operand")trace.push(["eval",i]);
   if(mutation==="early-call")trace.push(["call",slots.slice()]);
  }
  trace.push(["call",mutation==="flatten-tuple"?slots.flat():slots]);return {ok:true,trace};
 }
 let inputs=0,cases=0,success=0,staticReject=0,evalReject=0;
 function walk(args){
  inputs++;
  for(let fail=-1;fail<args.length;fail++){
   const r=reference(args,fail),v=lowered(args,fail);
   if(!same(r,v))throw Error(JSON.stringify({args,fail,r,v}));
   if(r.ok)success++;else if(r.trace.length)evalReject++;else staticReject++;
   cases++;
   for(const m of mutants)if(!same(r,lowered(args,fail,m)))killed[m]++;
  }
  if(args.length<4)for(const a of choices)walk([...args,a]);
 }
 walk([]);
 if(Object.values(killed).some(n=>n===0))throw Error("surviving mutant "+JSON.stringify(killed));
 return {inputs,cases,success,staticReject,evalReject,killed};
}
console.log(JSON.stringify(verify()));
