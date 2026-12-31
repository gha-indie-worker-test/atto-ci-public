// Finite delimiter-ownership refinement; not a real parser or guest proof.
function verify() {
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const args=[["id"],["number"],["string:semicolon,comma"],["id","+","number"],["id","(","number",",","number",")"],["(","id",",","id",")"],["[","number",",","number","]"],["{","id",":","number",";","}"],["(","bare","number",",","number",")"],["id","comment:;"]];
  function* lists(n,p=[]){if(!n){yield p;return} for(const a of args)yield* lists(n-1,[...p,a]);}
  const join=xs=>xs.flatMap((a,i)=>i?[",",...a]:a);
  const open=new Map([["(",")"],["[","]"],["{","}"]]);
  const close=new Set(open.values());
  // This automaton receives already classified argument tokens at a known root.
  // It is deliberately not a source lexer, precedence parser, or type checker.
  function boundary(tokens,context,mutant="none"){
    let stack=[],groups=[[]];
    if(context==="outer-argument"&&mutant!=="outer")return null;
    const expected=context==="grouped"?")":";";
    for(const t of tokens){
      if(t==="newline"||t.startsWith("comment:")){
        if(mutant==="newline"&&t==="newline"&&!stack.length)return groups;
        if(mutant==="comment"&&t==="comment:;"&&!stack.length)return groups;
        continue;
      }
      if(t===expected&&stack.length===0)return groups.every(x=>x.length)?groups:null;
      if(mutant==="brace"&&t==="}"&&!stack.length)return groups;
      if(open.has(t))stack.push(open.get(t));
      else if(close.has(t)){if(stack.pop()!==t)return null;}
      else if(t===";"&&!stack.length)return null;
      else if(t===","&&(!stack.length||mutant==="flatten")){
        if(!groups.at(-1).length)return null;
        groups.push([]);continue;
      }
      groups.at(-1).push(t);
    }
    return mutant==="eof"&&groups.every(x=>x.length)?groups:null;
  }
  let valid=0,invalid=0;const mutants=Object.fromEntries(["newline","comment","brace","flatten","eof","outer"].map(m=>[m,0]));
  function check(tokens,ctx,expected){
    assert(eq(boundary(tokens,ctx),expected),JSON.stringify({tokens,ctx,expected}));
    for(const m of Object.keys(mutants))if(!eq(boundary(tokens,ctx,m),expected))mutants[m]++;
    expected===null?invalid++:valid++;
  }
  for(let n=1;n<=4;n++)for(const xs of lists(n)){
    const body=join(xs),clean=xs.map(a=>a.filter(t=>!t.startsWith("comment:")));
    const multiline=body.flatMap(t=>t===","?[t,"newline"]: [t]);
    check([...body,";"],"statement",clean);
    check([...multiline,";"],"statement",clean);
    check([...body,")"],"grouped",clean);
    for(const suffix of [[],["newline"],["comment:;"],["}"],[")"]])check([...body,...suffix],"statement",null);
    check([...body,";"],"outer-argument",null);
  }
  for(const bad of [[",","number",";"],["number",",",";"],["number",",",",","number",";"],["(","number",";"],["(","number","]",";"]])check(bad,"statement",null);
  assert(Object.values(mutants).every(x=>x>0),"mutation control survived");
  return {valid,invalid,total:valid+invalid,mutants,bound:"1..4 arguments; 10 token-tree shapes"};
}
console.log(JSON.stringify(verify()));
