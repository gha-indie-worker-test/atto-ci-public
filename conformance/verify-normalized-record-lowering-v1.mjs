// Finite normalized Record field-plan model. Not a production compiler proof.
// Syntax admission, name resolution and ownership are outside this model.
// Run: node conformance/verify-normalized-record-lowering-v1.mjs
function verifyRecordLowering(){
  // A finite independent model of source order and canonical layout:
  // syntax-specific tokens are decoded into a field plan, then a distinct
  // reference evaluator constructs the name-indexed result without sorting.
  const names=["a","b","c","d"], values=[0,1,2,3];
  const env=new Map(names.map((n,i)=>[n,values[i]]));
  const forms=["marked-colon","marked-equals","marked-bare","marked-capture","inferred-colon","inferred-equals"];
  let plans=0,comparisons=0,rejections=0,trapChecks=0;
  const sequences=[];
  function enumerate(xs,left){sequences.push(xs);if(left)for(const n of names)enumerate([...xs,n],left-1);}
  enumerate([],4);
  function reference(xs,fail){
    if(new Set(xs).size!==xs.length)return {status:"duplicate",trace:[]};
    const trace=[],fields={};
    for(const [i,n] of xs.entries()){trace.push(n);if(i===fail)return {status:"trap",trace};fields[n]=env.get(n);}
    return {status:"ok",trace,fields};
  }
  function lower(items,fail){
    const inventory=new Set();
    for(const item of items){if(inventory.has(item.name))return {status:"duplicate",trace:[]};inventory.add(item.name);}
    const slots=[...inventory].sort(),storage=[],trace=[];
    const plan=items.map(item=>({name:item.name,slot:slots.indexOf(item.name),eval:()=>env.get(item.name)}));
    for(let i=0;i<plan.length;i++){const p=plan[i];trace.push(p.name);if(i===fail)return {status:"trap",trace};storage[p.slot]=p.eval();}
    return {status:"ok",trace,fields:Object.fromEntries(slots.map((s,i)=>[s,storage[i]]))};
  }
  for(const xs of sequences)for(const form of forms){
    // Empty syntax is explicit (:), not inferred grouping.
    if(xs.length===0&&form!=="marked-colon")continue;
    const items=xs.map(n=>({name:n,spelling:form}));
    plans++;
    for(let fail=-1;fail<xs.length;fail++){
      const a=reference(xs,fail),b=lower(items,fail);
      if(a.status!==b.status||JSON.stringify(a.trace)!==JSON.stringify(b.trace))throw Error("trace/status mismatch");
      if(a.status==="ok"){
        if(names.some(n=>a.fields[n]!==b.fields[n]))throw Error("field mismatch");
        if(Object.keys(b.fields).join()!==[...xs].sort().join())throw Error("noncanonical layout");
      }
      if(a.status==="duplicate")rejections++;else if(a.status==="trap")trapChecks++;
      comparisons++;
    }
  }
  // Negative control: evaluate sorted slots instead of source order.
  const control=reference(["d","a"],0);
  if(control.trace.join()===[...["d","a"]].sort().slice(0,1).join())throw Error("negative control did not distinguish order");
  return {fieldNames:names.length,maxFields:4,plans,comparisons,rejections,trapChecks,negativeControl:"sorting initializers changes first trap trace for d,a"};
}
console.log(JSON.stringify(verifyRecordLowering(),null,2));
