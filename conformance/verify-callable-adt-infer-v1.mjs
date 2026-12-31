// Host-only reduced grammar and abstract callable/ADT identity checks.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const I={kind:"int"},B={kind:"bool"},U={kind:"Unit"},T=(...slots)=>({kind:"Tuple",slots}),R={kind:"Record",fields:[]};
 const F=(params,result,effect="pure")=>({kind:"Fnc",params,result,effect});
 const E=(k,v)=>({kind:"Entry",k,v}),O=t=>({kind:"Option",payload:t}),Q=(t,e)=>({kind:"Result",ok:t,err:e});
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 // Deliberately finite grammar for the exact zero-argument spellings; not production lexer.
 function parse(s){
  const x=s.replace(/\s/g,"");
  if(/^(?:\(\)\.?|\|\|\.)(?:=>|->)int$/.test(x)||/^Fnc<int,(?:\(\)|\.\(\)|\(\|\|\))>$/.test(x))return F([],I);
  if(x==="(int)=>bool"||x==="(int=>bool)")return E(I,B);
  throw Error("unsupported model input");
 }
 const forms=["() => int","() -> int","(). => int","(). -> int","||. => int","||. -> int","Fnc<int, ()>","Fnc<int, .()>","Fnc<int, (||)>"];
 let aliases=0,distinct=0,adt=0,invocations=0,denials=0;
 for(const a of forms)for(const b of forms){assert(eq(parse(a),parse(b)),"alias mismatch");aliases++}
 const shapes=[F([],I),F([U],I),F([T()],I),F([R],I),F([I,B],I),F([T(I,B)],I),F([],U),F([],T()),F([],R),F([],I,"suspends"),F([],F([],I)),E(I,B)];
 for(let i=0;i<shapes.length;i++)for(let j=0;j<shapes.length;j++){assert(eq(shapes[i],shapes[j])===(i===j),"type collision");distinct++}
 function call(cb,args){if(cb.type.kind!=="Fnc"||!eq(cb.type.params,args.map(a=>a.type)))throw Error("signature");return cb.run(...args)}
 const value=(type,v)=>({type,v});
 for(const s of forms){
  const type=parse(s),cb={type,run:()=>value(I,42)},some={type:O(type),tag:"Some",payload:cb},none={type:O(type),tag:"None"},ok={type:Q(type,B),tag:"Ok",payload:cb},err={type:Q(B,type),tag:"Err",payload:cb};
  const checks=[some.payload===cb,none.payload===undefined,ok.payload===cb,err.payload===cb,!eq(some.type,ok.type),some.tag!==none.tag,!eq(ok.type,err.type),eq(O(O(type)).payload,O(type)),eq(T(type,U).slots[0],type),eq(parse("(int)=>bool"),E(I,B)),!eq(parse("(int=>bool)"),type)];
  for(const x of checks){assert(x,"ADT/type identity");adt++}
  for(const a of [some,ok,err]){assert(call(a.payload,[]).v===42,"invocation");invocations++}
  for(const args of [[value(U,0)],[value(T(),[])],[value(I,1)]]){let rejected=false;try{call(cb,args)}catch(e){rejected=e.message==="signature"}assert(rejected,"extra argument accepted");denials++}
 }
 for(const s of ["||=>int","(42).->int","Fnc<int>","Fnc<int,(),bool>","().int","()..=>int"]){let rejected=false;try{parse(s)}catch(e){rejected=e.message==="unsupported model input"}assert(rejected,"bad grammar accepted");denials++}
 return {aliases,distinct,adt,invocations,denials,scope:"HOST_ONLY finite spelling/type/tag/host invocation model"};
}
console.log(JSON.stringify(verify()));
