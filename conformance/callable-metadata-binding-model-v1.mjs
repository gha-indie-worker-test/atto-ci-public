// Bounded host-only model: not compiler execution.
// Run: node callable-metadata-binding-model-v1.mjs
function runModel(){
  const schema=[{name:"prefix",defaultValue:0},{name:"sep",defaultValue:1},{name:"tag",required:true}];
  const trap="trap";
  const check=(v,m)=>{if(!v)throw Error(m)};
  function binding(items,args,mutant=""){
    const seen=new Set(),slots=new Map(),trace=[];
    for(const [name,v] of items){
      if(!schema.some(s=>s.name===name)||seen.has(name)||![0,1,trap].includes(v))return {status:"reject",trace:[]};
      seen.add(name)
    }
    if(!seen.has("tag"))return {status:"reject",trace:[]};
    for(const [name,v] of items){
      trace.push("b:"+name);
      if(v===trap){
        if(mutant==="early-args")trace.push("a:0");
        return {status:"trap",trace};
      }
      slots.set(name,v);
    }
    for(const s of schema)if(!slots.has(s.name)){trace.push("d:"+s.name);slots.set(s.name,s.defaultValue)}
    for(let i=0;i<args.length;i++)trace.push("a:"+i);
    trace.push("call");
    return {status:"ok",trace,metadata:schema.map(s=>slots.get(s.name)),args:mutant==="consume-arg"?args.slice(1):args.slice()}
  }
  function oracle(items,args){
    const names=items.map(x=>x[0]);
    if(new Set(names).size!==names.length||!names.includes("tag")||items.some(([n,v])=>!["prefix","sep","tag"].includes(n)||![0,1,trap].includes(v)))return {status:"reject",trace:[]};
    const failed=items.findIndex(x=>x[1]===trap);
    if(failed>=0)return {status:"trap",trace:names.slice(0,failed+1).map(n=>"b:"+n)};
    const vals=Object.fromEntries(items);
    return {status:"ok",trace:[...names.map(n=>"b:"+n),...["prefix","sep"].filter(n=>!names.includes(n)).map(n=>"d:"+n),...args.map((_,i)=>"a:"+i),"call"],metadata:[vals.prefix??0,vals.sep??1,vals.tag],args:[...args]}
  }
  function* seq(alphabet,n){if(n===0){yield [];return}for(const v of alphabet)for(const tail of seq(alphabet,n-1))yield [v,...tail]}
  const alphabet=["prefix","sep","tag","args","self"].flatMap(n=>[0,1,trap,2].map(v=>[n,v]));
  let cases=0,ok=0,reject=0,traps=0,mutations=0;
  for(let n=0;n<=3;n++)for(const items of seq(alphabet,n))for(let arity=0;arity<=4;arity++)for(const args of seq([0,1],arity)){
    const a=binding(items,args),b=oracle(items,args);
    check(JSON.stringify(a)===JSON.stringify(b),"model disagreement");
    cases++;if(a.status==="ok")ok++;else if(a.status==="reject")reject++;else traps++;
  }
  for(const [items,args,mutant] of [[[["tag",0]],[1],"consume-arg"],[[["tag",trap]],[1],"early-args"]]){
    check(JSON.stringify(binding(items,args,mutant))!==JSON.stringify(oracle(items,args)),"mutation survived");mutations++
  }
  return {cases,ok,reject,traps,mutations}
}
console.log(JSON.stringify(runModel()));
