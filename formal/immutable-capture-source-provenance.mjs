// Independent bounded scalar capture eligibility model, not Rust compiler execution.
const report=(function verifyCaptureProvenance(){
 const types=["int","bool","float","unknown"];
 const nodes=[["int"],["bool"],["float"],["var","a"],["var","b"],["call"],["borrow"]];
 const eq=(a,b)=>a===b;
 const staged=(e,env,budget,depth=0)=>{
  if(depth>=32||budget.n<=0)return null;budget.n--;
  switch(e[0]){
   case "int":case "bool":case "float":return e[0];
   case "var":return env[e[1]]??null;
   case "ascribe":{const t=staged(e[1],env,budget,depth+1);return t===e[2]?t:null;}
   case "neg":{const t=staged(e[1],env,budget,depth+1);return t==="int"||t==="float"?t:null;}
   case "add":case "sub":case "mul":return staged(e[1],env,budget,depth+1)==="int"&&staged(e[2],env,budget,depth+1)==="int"?"int":null;
   default:return null;
  }
 };
 // independent bottom-up judgment using a table of all admitted operand signatures.
 const rules=new Map([["neg:int","int"],["neg:float","float"],["add:int,int","int"],["sub:int,int","int"],["mul:int,int","int"]]);
 function reference(e,env){
  const stack=[[e,false]],results=[];
  while(stack.length){const [x,done]=stack.pop();const k=x[0];const count=["neg","ascribe"].includes(k)?1:["add","sub","mul"].includes(k)?2:0;
   if(!done&&count){stack.push([x,true]);for(let i=count;i>=1;i--)stack.push([x[i],false]);continue;}
   if(count){const vals=results.splice(results.length-count,count);results.push(k==="ascribe"?(vals[0]===x[2]?vals[0]:null):rules.get(k+":"+vals.join(","))??null);}
   else results.push(["int","bool","float"].includes(k)?k:k==="var"?env[x[1]]??null:null);
  }return results[0];
 }
 const exprs=[...nodes,...nodes.map(a=>["neg",a]),...nodes.flatMap(a=>types.slice(0,3).map(t=>["ascribe",a,t])),...["add","sub","mul"].flatMap(op=>nodes.flatMap(a=>nodes.map(b=>[op,a,b])))];
 let cases=0,admitted=0,denied=0;const mutations={mutable:0,annotation:0,stale:0,unknown:0};
 for(const ta of types)for(const tb of types){
  const env={};if(ta!=="unknown")env.a=ta;if(tb!=="unknown")env.b=tb;
  for(const e of exprs)for(const kind of ["val","const","let"])for(const annotation of [null,"int","bool","float"])for(const fresh of [true,false]){
   const t=reference(e,env);
   const expected=fresh&&kind!=="let"&&t!==null&&(annotation===null||annotation===t)?t:null;
   const s=staged(e,env,{n:256});
   const actual=fresh&&kind!=="let"&&s!==null&&(annotation===null||annotation===s)?s:null;
   if(!eq(actual,expected))throw Error("capture staging mismatch");
   cases++;if(actual===null)denied++;else admitted++;
   if((fresh&&s!==null&&(annotation===null||annotation===s)?s:null)!==expected)mutations.mutable++;
   if((fresh&&kind!=="let"?s:null)!==expected)mutations.annotation++;
   if((kind!=="let"&&s!==null&&(annotation===null||annotation===s)?s:null)!==expected)mutations.stale++;
   const guessed=staged(e,{a:env.a??"int",b:env.b??"int"},{n:256});
   if((fresh&&kind!=="let"&&guessed!==null&&(annotation===null||annotation===guessed)?guessed:null)!==expected)mutations.unknown++;
  }
 }
 let deep=["int"];for(let i=0;i<33;i++)deep=["neg",deep];
 if(staged(deep,{}, {n:256})!==null||staged(["add",["int"],["int"]],{}, {n:2})!==null)throw Error("resource limit");
 if(Object.values(mutations).some(n=>!n))throw Error("mutation escaped");
 return {cases,admitted,denied,mutations,resourceControls:2};
})();
console.log(JSON.stringify(report,null,2));
