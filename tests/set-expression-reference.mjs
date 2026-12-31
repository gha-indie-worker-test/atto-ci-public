// Bounded host reference; NOT compiler execution. Node.js, no dependencies.
const result = (function checkMutationExpressions(){
  const ops=["post++","pre++","post--","pre--","+=","-=","*=","/=","<-"];
  const mutants=["post-new","pre-old","compound-old","double-resolve","double-rhs","early-store","ignore-denial","read-on-assignment","result-on-error"];
  function run(op,old,rhs,placeOK,rhsOK,consume,mutant=""){
    const trace=["resolve"];let slot=old,value=null,status="ok";
    if(mutant==="double-resolve")trace.push("resolve");
    if(!placeOK&&mutant!=="ignore-denial")return {trace,slot,value,status:"place"};
    const assignment=op==="<-", unary=op.startsWith("post")||op.startsWith("pre");
    if(!assignment||mutant==="read-on-assignment")trace.push("read");
    if(!unary){
      trace.push("rhs");
      if(mutant==="double-rhs")trace.push("rhs");
      if(!rhsOK)return {trace,slot,value,status:"rhs"};
    }
    trace.push("compute");
    let next;
    switch(op){
      case "post++":case "pre++":next=old+1;break;
      case "post--":case "pre--":next=old-1;break;
      case "+=":next=old+rhs;break;
      case "-=":next=old-rhs;break;
      case "*=":next=old*rhs;break;
      case "/=":next=rhs===0?NaN:Math.trunc(old/rhs);break;
      case "<-":next=rhs;break;
    }
    if(mutant==="early-store"){trace.push("write");slot=next;}
    if(!Number.isInteger(next)||next<-128||next>127)return {trace,slot,value:mutant==="result-on-error"?old:null,status:"arithmetic"};
    trace.push("write");slot=next;
    if(consume){
      const oldResult=op.startsWith("post");
      value=(oldResult&&mutant!=="post-new")||(!oldResult&&mutant==="pre-old"&&op.startsWith("pre"))||(!unary&&!assignment&&mutant==="compound-old")?old:next;
      trace.push("result");
    }
    return {trace,slot,value,status};
  }
  function oracle(op,a,b,p,r,c){
    const unary=["pre++","post++","pre--","post--"].includes(op), post=op.startsWith("post"), assign=op==="<-";
    let t=["resolve"];
    if(!p)return {trace:t,slot:a,value:null,status:"place"};
    if(!assign)t.push("read");
    if(!unary){t.push("rhs");if(!r)return {trace:t,slot:a,value:null,status:"rhs"};}
    t.push("compute");
    let x=BigInt(a),y=BigInt(b),v;
    if(op==="/="&&y===0n)return {trace:t,slot:a,value:null,status:"arithmetic"};
    if(assign)v=y;
    else if(unary)v=x+(op.endsWith("++")?1n:-1n);
    else if(op==="+=")v=x+y;
    else if(op==="-=")v=x-y;
    else if(op==="*=")v=x*y;
    else v=x/y;
    if(v< -128n||v>127n)return {trace:t,slot:a,value:null,status:"arithmetic"};
    t.push("write");if(c)t.push("result");
    return {trace:t,slot:Number(v),value:c?(post?a:Number(v)):null,status:"ok"};
  }
  let count=0,failures=0,success=0;
  const killed=new Set();
  for(const op of ops)for(let a=-128;a<=127;a++)for(let b=-128;b<=127;b++){
    if((op.startsWith("pre")||op.startsWith("post"))&&b!==0)continue;
    for(const p of [false,true])for(const r of [false,true])for(const c of [false,true]){
      const expected=oracle(op,a,b,p,r,c);
      const actual=run(op,a,b,p,r,c);
      const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
      if(!eq(actual,expected))throw Error(JSON.stringify({op,a,b,p,r,c,actual,expected}));
      count++;if(expected.status==="ok")success++;else failures++;
      for(const m of mutants)if(!killed.has(m)&&!eq(run(op,a,b,p,r,c,m),expected))killed.add(m);
    }
  }
  if(killed.size!==mutants.length)throw Error("surviving mutant: "+mutants.filter(x=>!killed.has(x)));
  return {count,success,failures,killed:[...killed].sort()};
})();
console.log(JSON.stringify(result));
