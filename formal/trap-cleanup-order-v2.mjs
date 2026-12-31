function model(){
 const kinds=["some","none","err","throw","raise","panic","cancel","host"];
 const terminals=new Set(["raise","panic","cancel","host"]);
 const ids={some:{id:1},none:{id:2},err:{id:3},throw:{id:4},raise:{id:5},panic:{id:6},cancel:{id:7},host:{id:8}};
 const mutations=["skipCleanup","doubleCleanup","normalizeBeforeCleanup","catchTerminal","replaceOriginal","cleanupLoses","allocateOnPreserve"];
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const normalize=(kind,preserve,events,mutation)=>{
   if(kind==="none"&&(!preserve||mutation==="allocateOnPreserve")){events.push("allocate");return ["err","fresh"];}
   if(kind==="none")return ["ok","none"];
   if(kind==="some")return ["ok",ids.some];
   if(kind==="err"||kind==="throw")return ["err",mutation==="replaceOriginal"?{...ids[kind]}:ids[kind]];
   if(terminals.has(kind))return mutation==="catchTerminal"?["err",ids[kind]]:[kind,ids[kind]];
   throw Error("unknown outcome");
 };
 // Scope: each operand reaches exactly one explicit cleanup boundary.
 // An escaping cleanup outcome replaces the normal operand completion;
 // competing exceptional outcomes use a supplied arbitration decision.
 const run=(operand,cleanup,winner,preserve,mutation="")=>{
   let events=["evaluate"],out;
   if(mutation==="normalizeBeforeCleanup")out=normalize(operand,preserve,events,mutation);
   if(mutation!=="skipCleanup")events.push("cleanup");
   if(mutation==="doubleCleanup")events.push("cleanup");
   const selected=cleanup==="normal"||mutation==="cleanupLoses"?operand:
      (["some","none","err"].includes(operand)?cleanup:winner==="cleanup"?cleanup:operand);
   if(mutation!=="normalizeBeforeCleanup")out=normalize(selected,preserve,events,mutation);
   return {events,out,selected};
 };
 let cases=0;const killed=new Set();
 for(const operand of kinds)for(const cleanup of ["normal","throw","raise","panic","cancel","host"])
 for(const winner of ["operand","cleanup"])for(const preserve of [false,true]){
   const selected=cleanup==="normal"?operand:
     (["some","none","err"].includes(operand)?cleanup:winner==="cleanup"?cleanup:operand);
   const expectKind=selected==="some"||selected==="none"&&preserve?"ok":
      selected==="none"||selected==="err"||selected==="throw"?"err":selected;
   const payload=selected==="none"?(preserve?"none":"fresh"):ids[selected];
   const events=["evaluate","cleanup",...selected==="none"&&!preserve?["allocate"]:[]];
   const good=x=>x.selected===selected&&x.out[0]===expectKind&&x.out[1]===payload&&JSON.stringify(x.events)===JSON.stringify(events);
   assert(good(run(operand,cleanup,winner,preserve)),"bad reference case");
   cases++;
   for(const m of mutations)if(!good(run(operand,cleanup,winner,preserve,m)))killed.add(m);
 }
 assert(killed.size===mutations.length,"surviving mutants");
 return {cases,mutations_detected:killed.size,guest_executions:0,assumption:"cleanup arbitration provided; one completed cleanup boundary"};
}
console.log(JSON.stringify(model()));
