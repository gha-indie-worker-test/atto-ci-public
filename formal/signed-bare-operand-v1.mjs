// Bounded abstract model of receiver-first resolution, not a parser or IR proof.
// Same-line sign/operand trivia only; newline policy and real type checking are outside scope.
function verifySignedResolution(){
 const receivers=[
  {local:"none",global:"fn",expected:"invoke"},
  {local:"fn",global:"none",expected:"invoke"},
  {local:"fn",global:"fn",expected:"invoke"},
  {local:"number-field",global:"fn",expected:"arithmetic"},
  {local:"number-field",global:"none",expected:"arithmetic"},
  {local:"scalar",global:"fn",expected:"reject"},
  {local:"method",global:"fn",expected:"reject"},
  {local:"none",global:"none",expected:"reject"},
  {local:"none",global:"nominal",expected:"reject"}
 ];
 const gaps=[""," ","\t","/* gap */"," /* gap */ "];
 const operands=["5","x","(x+1)","9223372036854775808","1.25"];
 const signs=["-","+"];
 const mutants={"attached-only":0,"global-first":0,"arity-fallback":0,"all-members-call":0,"arity-first":0,"ignore-comma-context":0};
 function candidate(c,mutant=""){
  let binding=c.local==="none"?c.global:c.local;
  if(mutant==="global-first"&&c.global==="fn")binding="fn";
  if(mutant==="all-members-call"&&binding==="number-field")binding="fn";
  if(mutant==="attached-only"&&c.gap!=="")return "reject";
  if(mutant==="arity-first"&&c.arity!==c.count)return "reject";
  if(binding==="fn"){
   if(c.arity===c.count)return "invoke";
   return mutant==="arity-fallback"?"arithmetic":"reject";
  }
  if(binding==="number-field")return c.count===1||c.context==="tuple"&&mutant!=="ignore-comma-context"?"arithmetic":"reject";
  return "reject";
 }
 let checked=0,invocation=0,arithmetic=0,rejected=0,whitespaceChecks=0;
 for(const receiver of receivers)for(const sign of signs)for(const operand of operands)
 for(const arity of [0,1,2,3])for(const count of [1,2,3])for(const context of ["root","tuple"]){
  const expected=receiver.expected==="invoke"?(arity===count?"invoke":"reject"):
    receiver.expected==="arithmetic"?(count===1||context==="tuple"?"arithmetic":"reject"):"reject";
  let reference;
  for(const gap of gaps){
   const c={...receiver,sign,operand,arity,count,context,gap};
   const actual=candidate(c);
   if(actual!==expected)throw Error(JSON.stringify({c,actual,expected}));
   if(reference===undefined)reference=actual;
   else {if(reference!==actual)throw Error("whitespace changed resolution");whitespaceChecks++;}
   checked++;if(actual==="invoke")invocation++;else if(actual==="arithmetic")arithmetic++;else rejected++;
   for(const m of Object.keys(mutants))if(candidate(c,m)!==expected)mutants[m]++;
  }
 }
 if(Object.values(mutants).some(n=>n===0))throw Error("mutation survived");
 // A signed argument must preserve the ordinary unary tree, not a sign
 // distributed over the remaining arithmetic. Conversely a member remains
 // the left operand of the ordinary binary tree.
 let precedenceChecks=0,distributedSignWitnesses=0;
 for(let member=-8;member<=8;member++)for(let x=-8;x<=8;x++)for(let y=-8;y<=8;y++){
  const argument=(-x)*2+y;
  const ordinary=member-x*2+y;
  if(argument!==0-x*2+y||ordinary!==((member-(x*2))+y))throw Error("precedence");
  if(argument!==-(x*2+y))distributedSignWitnesses++;
  precedenceChecks++;
 }
 if(!distributedSignWitnesses)throw Error("weak precedence control");
 return {checked,invocation,arithmetic,rejected,whitespaceChecks,mutants,precedenceChecks,distributedSignWitnesses};
}
console.log(JSON.stringify(verifySignedResolution()));
