// Bounded source-free reference model. Run with node. Not compiler evidence.
function verify(){
  // Abstract parser-selection model; tokens are preclassified by the real lexer.
  // No claim of production parser, type checking, or executable guest parity.
  const contexts=["static","local","expression","pattern"];
  const prefixes=["named-fnc","fnc-binding","bare-binding","anonymous-fnc","unmarked"];
  const heads=["paren","pipe","bare"];
  const annotations=["colon","fat-arrow","missing"];
  const bools=[false,true];
  function select(c,p,h,a,closed,body,terminated,mutant=""){
    if(c==="pattern")return "reject";
    if(!closed||!body||(!terminated&&c!=="expression"))return "reject";
    if(p==="named-fnc"&&c!=="expression"&&h==="paren"&&a==="colon")return "named";
    if(p==="fnc-binding"&&c!=="expression"&&((h==="paren"&&a==="colon")||(h==="pipe"&&a!=="missing")))return "binding";
    if(p==="bare-binding"&&c==="static"&&mutant==="unmarked-paren"&&h==="paren"&&a==="colon")return "binding";
    if(p==="anonymous-fnc"&&c==="expression"&&h==="paren"&&a==="colon")return "expression";
    if(p==="anonymous-fnc"&&c==="static"&&h==="paren"&&a==="colon")return "binding";
    if(p==="unmarked"&&c==="expression"&&h==="pipe"&&a!=="missing")return "expression";
    return "reject";
  }
  const allowed=new Map();
  function allow(c,p,h,a,result){allowed.set([c,p,h,a].join("/"),result);}
  for(const c of ["static","local"]){allow(c,"named-fnc","paren","colon","named");allow(c,"fnc-binding","paren","colon","binding");for(const a of ["colon","fat-arrow"])allow(c,"fnc-binding","pipe",a,"binding");}
  allow("static","anonymous-fnc","paren","colon","binding");
  allow("expression","anonymous-fnc","paren","colon","expression");
  for(const a of ["colon","fat-arrow"])allow("expression","unmarked","pipe",a,"expression");
  let cases=0,admitted=0,checks=0;
  const check=(x,m)=>{checks++;if(!x)throw Error(m)};
  for(const c of contexts)for(const p of prefixes)for(const h of heads)for(const a of annotations)for(const closed of bools)for(const body of bools)for(const terminated of bools){
    const want=closed&&body&&(terminated||c==="expression")?(allowed.get([c,p,h,a].join("/"))??"reject"):"reject";
    const got=select(c,p,h,a,closed,body,terminated);
    check(got===want,[c,p,h,a,closed,body,terminated].join("/"));cases++;if(got!=="reject")admitted++;
  }
  check(select("static","bare-binding","paren","colon",true,true,true,"unmarked-paren")!=="reject","mutant witness");
  check(select("static","bare-binding","paren","colon",true,true,true)==="reject","unmarked forbidden");
  // Model calls rather than initialization: all four source forms run exactly
  // one body per call, preserving result/failure and loan cleanup.
  let traces=0;
  for(const form of ["named","pipe","anonymous-fnc","marked-paren"])for(const calls of [0,1,2,3])for(const fails of bools){
    let evaluated=0,acquired=0,released=0,results=[];
    const invoke=x=>{acquired++;try{evaluated++;if(fails)throw Error("body");return x+1;}finally{released++;}};
    const target=form==="named"?invoke:(x=>invoke(x));
    check(evaluated===0,"eager initializer");
    for(let i=0;i<calls;i++){try{results.push(target(i));}catch(e){results.push(e.message);}}
    check(evaluated===calls&&acquired===calls&&released===calls,"once-only and cleanup");
    check(results.every((v,i)=>v===(fails?"body":i+1)),"outcome");
    traces++;
  }
  return {cases,admitted,checks,traces,scope:"bounded preclassified explicit typed grammar delta and abstract call trace; NOT production parser/guest evidence"};
}
console.log(JSON.stringify(verify()));
