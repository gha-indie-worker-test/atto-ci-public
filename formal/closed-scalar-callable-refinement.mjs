// Independent finite arithmetic semantics / private-helper lowering reference.
// Not production compiler output; no runtime or AOT qualification.
const report = (function verifyClosedScalarLowering() {
 const min=-(1n<<63n), max=(1n<<63n)-1n;
 const leaves=[min,min+1n,-2n,-1n,0n,1n,2n,max-1n,max].map(v=>({k:"lit",v}));
 const ops=["add","sub","mul"];
 const ref=e=>{
  if(e.k==="lit")return {v:e.v};
  const l=ref(e.a);if("trap" in l)return l;
  let value;
  if(e.k==="neg")value=-l.v;
  else {const r=ref(e.b);if("trap" in r)return r;value=e.k==="add"?l.v+r.v:e.k==="sub"?l.v-r.v:l.v*r.v;}
  return value<min||value>max?{trap:"overflow"}:{v:value};
 };
 function lower(e,code){
  if(e.k==="lit"){code.push(["push",e.v]);return;}
  lower(e.a,code);if(e.k!=="neg")lower(e.b,code);code.push([e.k]);
 }
 function execute(code,mutation=""){
  const stack=[];
  for(const [op,value] of code){
   if(op==="push"){stack.push(value);continue;}
   const right=stack.pop();let raw;
   if(op==="neg")raw=-right;
   else {const left=stack.pop();
    raw=op==="add"?left+right:op==="sub"?(mutation==="swap-sub"?right-left:left-right):left*right;
   }
   const wrapped=BigInt.asIntN(64,raw);
   if(wrapped!==raw&&mutation!=="wrap")return {trap:"overflow"};
   stack.push(wrapped);
  }
  if(stack.length!==1)throw Error("bad stack");
  return {v:mutation==="discard-return"?0n:stack[0]};
 }
 function same(a,b){return "trap" in a?"trap" in b&&a.trap===b.trap:"v" in b&&a.v===b.v;}
 let checked=0,traps=0,values=0,maxInstructions=0;const mutations=new Map([["swap-sub",null],["wrap",null],["discard-return",null]]);
 const show=e=>e.k==="lit"?String(e.v):e.k==="neg"?"(-"+show(e.a)+")":"("+show(e.a)+" "+e.k+" "+show(e.b)+")";
 function test(e){
  const code=[];lower(e,code);const wanted=ref(e);const got=execute(code);
  if(!same(wanted,got))throw Error("mismatch "+show(e));
  checked++;if("trap" in wanted)traps++;else values++;maxInstructions=Math.max(maxInstructions,code.length);
  for(const [m,found] of mutations)if(!found&&!same(wanted,execute(code,m)))mutations.set(m,show(e));
 }
 // Exhaustive all ordered ASTs of height <= 2 in this finite literal alphabet.
 // Each level contains all previous expressions, unary negation over those
 // expressions, and all ordered binary combinations.
 function extend(prev){return [...leaves,...prev.map(a=>({k:"neg",a})),...ops.flatMap(k=>prev.flatMap(a=>prev.map(b=>({k,a,b}))))];}
 const level1=extend(leaves);
 for(const e of leaves)test(e);
 for(const a of level1)test({k:"neg",a});
 for(const k of ops)for(const a of level1)for(const b of level1)test({k,a,b});
 if([...mutations.values()].some(x=>!x))throw Error("undetected mutation");
 return {checked,values,traps,maxInstructions,mutations:[...mutations].map(([rule,counterexample])=>({rule,counterexample}))};
})();
console.log(JSON.stringify(report,null,2));
