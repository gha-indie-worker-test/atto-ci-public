// Abstract reference only; fixtures require actual backend execution.
function verifyLeadingLambdaModel(){
 const spellings=["wrapped","bullet","other"],bits=[false,true],types=["int","bool"],kinds=["expression","block"];
 function normalize(x,fault=""){
  if(x.spelling==="other"&&fault!=="allowOther")return null;
  if(!x.pipes&&fault!=="allowBare")return null;
  if(x.duplicate&&fault!=="allowDuplicate")return null;
  if(x.declared!==x.actual&&fault!=="ignoreType")return null;
  if(x.kind==="block"&&!x.returned&&fault!=="allowFallthrough")return null;
  return {type:fault==="eraseType"?null:x.declared,arity:x.arity,kind:x.kind,capture:x.capture};
 }
 function oracle(x){const ok=["wrapped","bullet"].includes(x.spelling)&&x.pipes&&!x.duplicate&&x.declared===x.actual&&(x.kind==="expression"||x.returned);return ok?{type:x.declared,arity:x.arity,kind:x.kind,capture:x.capture}:null;}
 const faults=["allowOther","allowBare","allowDuplicate","ignoreType","allowFallthrough","eraseType"],mutants=Object.fromEntries(faults.map(f=>[f,0]));
 let cases=0,admitted=0,denied=0,spellingChecks=0;const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(const spelling of spellings)for(const pipes of bits)for(const duplicate of bits)for(const declared of types)for(const actual of types)for(const kind of kinds)for(const returned of bits)for(const arity of [0,1,2])for(const capture of bits){
  const x={spelling,pipes,duplicate,declared,actual,kind,returned,arity,capture},expected=oracle(x),got=normalize(x);
  if(!same(got,expected))throw Error("normalization mismatch");cases++;if(got)admitted++;else denied++;
  if(spelling==="wrapped"){if(!same(got,normalize({...x,spelling:"bullet"})))throw Error("spelling mismatch");spellingChecks++;}
  for(const f of faults)if(!same(normalize(x,f),expected))mutants[f]++;
 }if(Object.values(mutants).some(n=>n===0))throw Error("mutant survived");return{cases,admitted,denied,spellingChecks,mutants};
}
console.log(JSON.stringify(verifyLeadingLambdaModel()));
