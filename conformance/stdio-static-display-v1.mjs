// Host-only scalar reference; not compiled guest evidence.
function render(mode,args) {
  if(!["print","println","log"].includes(mode)) throw Error("mode");
  const sep=mode==="log"?" ":"", suffix=mode==="print"?"":"\n";
  const values=args.map(v=>{
    if(typeof v==="string")return v;
    if(typeof v==="boolean"||typeof v==="bigint")return String(v);
    throw Error("unsupported");
  });
  return values.join(sep)+suffix;
}
function verify() {
  const alphabet=["","A","é","\0","\n",true,-42n], modes=["print","println","log"];
  let count=0, negatives=0;
  function check(cond){if(!cond)throw Error("assertion failed")}
  function visit(xs){
    for(const mode of modes){
      let expected="";
      for(let i=0;i<xs.length;i++){
        if(i>0&&mode==="log")expected+=" ";
        expected+=typeof xs[i]==="string"?xs[i]:String(xs[i]);
      }
      if(mode!=="print")expected+="\n";
      check(render(mode,xs)===expected);count++;
    }
    check(render("println",xs)===render("print",xs)+"\n");
    if(xs.length<4)for(const v of alphabet)visit([...xs,v]);
  }
  visit([]);
  for(const x of [null,{},[],1.5,undefined])for(const m of modes){
    let rejected=false;try{render(m,[x])}catch{rejected=true}
    check(rejected);negatives++;
  }
  check(render("log",["a","","b"])==="a  b\n");
  check(render("print",Array(32).fill("x"))==="x".repeat(32));
  check(render("log",Array(32).fill(""))===" ".repeat(31)+"\n");
  check(render("log",[-9223372036854775808n,9223372036854775807n])==="-9223372036854775808 9223372036854775807\n");
  return {exhaustiveModeCases:count,negativeCases:negatives,additionalAssertions:4};
}
console.log(JSON.stringify(verify()));
