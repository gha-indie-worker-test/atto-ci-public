// Exhaustive finite ownership-mask refinement; no guest or allocator evidence.
// Run: node tests/pipeline-conditional-drop-refinement-v1.mjs
function verifyConditionalDrop(){
 const U=1,L=2,M=4,D=8,atoms=[U,L,M,D];
 const masks=Array.from({length:15},(_,i)=>i+1);
 const abstract=(m,op)=>op==="drop_if_owned"?(m&~L)|((m&L)?D:0):op==="read"||op==="move"||op==="drop"?m===L?(op==="read"?L:op==="move"?M:D):null:null;
 const concrete=(s,op)=>op==="drop_if_owned"?s===L?D:s:s===L?op==="read"?L:op==="move"?M:D:null;
 let joins=0,transfers=0,distributive=0,exact=0;const mutants={unconditional:0,skip_owned:0,forget_moved:0,read_maybe_owned:0};
 for(const a of masks)for(const b of masks){
  const union=a|b;joins++;
  const ca=abstract(a,"drop_if_owned"),cb=abstract(b,"drop_if_owned");
  if(abstract(union,"drop_if_owned")!==(ca|cb))throw Error("non-distributive");
  distributive++;
 }
 for(const m of masks)for(const op of ["drop_if_owned","read","move","drop"]){
  let expected=0,invalid=false;for(const s of atoms)if(m&s){const t=concrete(s,op);if(t===null)invalid=true;else expected|=t;}
  const actual=abstract(m,op);if(actual!==(invalid?null:expected))throw Error("abstract/concrete mismatch");
  transfers++;
  if(op==="drop_if_owned"){
   for(const s of atoms)if(m&s){const after=concrete(s,op),drops=Number(s===L);if((after===D&&s!==D)!==Boolean(drops))throw Error("drop count");exact++;}
   if(D!==actual)mutants.unconditional++;
   if(m!==actual)mutants.skip_owned++;
   if((actual&~M)!==actual)mutants.forget_moved++;
  }
  if(op==="read"&&(m&L)&&m!==L)mutants.read_maybe_owned++;
 }
 if(Object.values(mutants).some(x=>x===0))throw Error("missing negative");
 return {joins,transfers,distributive,exact,mutants};
}
console.log(JSON.stringify(verifyConditionalDrop(),null,2));
