// Finite capture-order reference oracle; not actual compiler execution.
function checkOrders(){
 let cases=0,perms=0;const mutants={canonical_eval:0,early_ordinary:0,rebind:0,wrong_slot:0};
 function visit(order,n){
  if(order.length<n){for(let i=0;i<n;i++)if(!order.includes(i))visit([...order,i],n);return;}
  perms++;
  const values=Array.from({length:n},(_,i)=>i+17),source=[...order,n,n+1];
  for(let fail=-1;fail<source.length;fail++){
   const trap=fail<0?-1:source[fail];
   // Oracle: prefix of source order, and initialized schema slots by identity.
   const expectedTrace=source.slice(0,fail<0?source.length:fail+1);
   const expectedSlots=Array.from({length:n},(_,k)=>expectedTrace.includes(k)&&k!==trap?values[k]:null);
   const expected={trace:expectedTrace,bad:trap,slots:expectedSlots};
   // Implement capture and invoke as separate phases, with an independent
   // adapter that assigns evaluated lexical actuals to canonical schema slots.
   function lowered(mode){
    const trace=[],slots=Array(n).fill(null),actual=[];
    let bad=-1;
    function evaluate(k){trace.push(k);if(k===trap){bad=k;return null;}return k<n?values[k]:k+17;}
    const seq=mode==="canonical_eval"?Array.from({length:n},(_,i)=>i):order;
    function ordinary(){for(let k=n;k<n+2;k++){evaluate(k);if(bad>=0)break;}}
    if(mode==="early_ordinary")ordinary();
    if(bad<0)for(let j=0;j<seq.length;j++){
      const k=seq[j],v=evaluate(k);
      if(bad>=0)break;
      if(mode==="stored")slots[k]=v;
      else actual.push([mode==="wrong_slot"?j:k,v]);
    }
    for(const [k,v] of actual)slots[k]=v;
    if(mode!=="early_ordinary"&&bad<0)ordinary();
    if(mode==="rebind"&&bad<0)for(const k of seq)evaluate(k);
    return {trace,bad,slots};
   }
   const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
   if(!eq(lowered("direct"),expected)||!eq(lowered("stored"),expected))throw Error("capture mismatch");
   for(const m of Object.keys(mutants))if(!eq(lowered(m),expected))mutants[m]++;
   cases++;
  }
 }
 for(let n=1;n<=8;n++)visit([],n);
 if(Object.values(mutants).some(n=>!n))throw Error("undetected mutant");
 return {perms,cases,mutants};
}
console.log(JSON.stringify(checkOrders(),null,2));
