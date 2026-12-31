// Bounded abstract model, not compiler execution. Mixed nesting is a proposal.
function verifyDispatchModel() {
  const variants = [
    {kind:"do-match"}, {kind:"do-switch"}, {kind:"do-select"}, {kind:"block"},
    {kind:"match",type:"int"}, {kind:"switch",type:"bool"}, {kind:"select",type:"int"},
    {kind:"lambda",type:"void"}, {kind:"task",type:"bool"}
  ];
  const isTarget = frame => frame.type !== undefined;
  const values = ["int","bool","void"];
  const eq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  function reference(stack, value, i=stack.length-1) {
    const f=stack[i];
    if(isTarget(f)) return f.type===value ? {target:i,cleanup:[i]} : {reject:true};
    const next=reference(stack,value,i-1);
    return next.reject?next:{target:next.target,cleanup:[i,...next.cleanup]};
  }
  function lower(stack,value,mutant="none") {
    let target=-1;
    for(let i=stack.length-1;i>=0;i--){
      const f=stack[i];
      if(mutant==="do-local" && f.kind.startsWith("do-"))return value==="void"?{target:i,cleanup:[i]}:{reject:true};
      if(isTarget(f) && !(mutant==="skip-value"&&["match","switch","select"].includes(f.kind))){target=i;break}
    }
    if(target<0||stack[target].type!==value)return {reject:true};
    let cleanup=[];
    for(let i=stack.length-1;i>=target;i--)cleanup.push(i);
    if(mutant==="reverse-cleanup")cleanup.reverse();
    if(mutant==="caller-cleanup"&&target>0)cleanup.push(0);
    return {target,cleanup};
  }
  let checked=0,accepted=0,rejected=0;
  const mutationCounts=Object.fromEntries(["do-local","skip-value","reverse-cleanup","caller-cleanup"].map(x=>[x,0]));
  function visit(stack,remaining) {
    for(const v of values){
      const expected=reference(stack,v);
      if(!eq(lower(stack,v),expected))throw Error("reference mismatch");
      checked++; if(expected.reject)rejected++;else accepted++;
      for(const k of Object.keys(mutationCounts))if(!eq(lower(stack,v,k),expected))mutationCounts[k]++;
    }
    if(remaining===0)return;
    for(const f of variants)visit([...stack,f],remaining-1);
  }
  for(const type of values)visit([{kind:"callable",type}],5);
  if(Object.values(mutationCounts).some(x=>x===0))throw Error("undetected mutation");
  return {checked,accepted,rejected,mutationCounts,maxNestedRegions:5,model:"abstract lexical return targets; proposed transparent mixed nesting; not guest proof"};
}
console.log(JSON.stringify(verifyDispatchModel()));
