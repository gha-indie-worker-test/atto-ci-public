// Abstract transitive effect admission: trusted complete operation graph and authentic allocation roots.
// No source extraction, proof of physical identity, weak-memory or actual compiler authorization.
// Recursive calls, unresolved calls, observable effects and invalid ranges deny admission.
function audit(){
  // Trusted abstract operation inventory; no source extraction or optimizer authorization.
  const U=2n**64n-1n;
  const fail=m=>{throw Error(m)};
  function summary(graph,entry,mode="baseline"){
    const active=new Set(),memo=new Map();
    const walk=id=>{
      if(active.has(id))fail("recursive call");
      if(memo.has(id))return memo.get(id);
      const body=graph.get(id);
      if(!Array.isArray(body))fail("unknown call");
      active.add(id);
      const out=[];
      for(const op of body){
        if(op.kind==="call"){if(mode!=="omit-call")out.push(...walk(op.target));}
        else if(op.kind==="read"||op.kind==="write"){
          if(typeof op.root!=="string"||!op.root||typeof op.lo!=="bigint"||typeof op.hi!=="bigint"||op.lo<0n||op.hi>U||op.lo>=op.hi)fail("bad range");
          if(mode!=="omit-read"||op.kind!=="read")out.push(op);
        }else if(mode!=="ignore-effect")fail("observable or unknown effect");
        if(out.length>256)fail("effect budget");
      }
      active.delete(id);memo.set(id,out);return out;
    };
    if(graph.size>16)fail("function budget");
    return walk(entry);
  }
  function admit(graph,a,b,mode="baseline"){
    try{
      const x=summary(graph,a,mode),y=summary(graph,b,mode);
      return !x.some(p=>y.some(q=>p.root===q.root&&p.lo<q.hi&&q.lo<p.hi&&(p.kind==="write"||q.kind==="write")));
    }catch{return false;}
  }
  const ops=[{kind:"read",root:"r",lo:0n,hi:1n},{kind:"read",root:"r",lo:1n,hi:2n},{kind:"write",root:"r",lo:0n,hi:1n},{kind:"write",root:"r",lo:1n,hi:2n},{kind:"write",root:"s",lo:0n,hi:1n},{kind:"emit"},{kind:"call",target:"leaf"},{kind:"call",target:"missing"}];
  const leafs=ops.slice(0,6);
  const bodies=ops.flatMap(a=>ops.map(b=>[a,b]));
  function oracle(graph,a,b){
    // Independent explicit cell expansion; bounded domain only.
    const expand=(id,depth=0)=>{
      if(depth>2||!graph.has(id))throw Error("bad call");
      const cells=[];
      for(const o of graph.get(id)){
        if(o.kind==="call")cells.push(...expand(o.target,depth+1));
        else if(o.kind==="read"||o.kind==="write"){
          for(let i=o.lo;i<o.hi;i++)cells.push([o.root+":"+i,o.kind]);
        }else throw Error("effect");
      }
      return cells;
    };
    try{
      const aa=expand(a),bb=expand(b);
      for(const [addr,kind] of aa)for(const [other,kind2] of bb)if(addr===other&&(kind==="write"||kind2==="write"))return false;
      return true;
    }catch{return false;}
  }
  let checked=0,admitted=0;const mutants={"omit-call":0,"omit-read":0,"ignore-effect":0};
  for(const leaf of leafs)for(const a of bodies)for(const b of bodies){
    const graph=new Map([["leaf",[leaf]],["a",a],["b",b]]);
    const expected=oracle(graph,"a","b"),got=admit(graph,"a","b");
    if(expected!==got)fail("oracle disagreement");
    checked++;if(got)admitted++;
    for(const m of Object.keys(mutants))if(admit(graph,"a","b",m)&&!expected)mutants[m]++;
  }
  const denials=[
    new Map([["a",[{kind:"call",target:"a"}]],["b",[]]]),
    new Map([["a",[{kind:"call",target:"c"}]],["c",[{kind:"call",target:"a"}]],["b",[]]]),
    new Map([["a",[{kind:"write",root:"r",lo:U,hi:U+1n}]],["b",[]]]),
    new Map([["a",[{kind:"write",root:"r",lo:1n,hi:1n}]],["b",[]]]),
    new Map([["a",[{kind:"suspend"}]],["b",[]]]),
    new Map([["a",Array(257).fill(ops[0])],["b",[]]])
  ];
  for(const graph of denials)if(admit(graph,"a","b"))fail("invalid graph admitted");
  if(!admitted||Object.values(mutants).some(x=>!x))fail("vacuous test");
  return {checked,admitted,denied:checked-admitted,mutants,directedDenials:denials.length};
}
console.log(JSON.stringify(audit(),null,2));
