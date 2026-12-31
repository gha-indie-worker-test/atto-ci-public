// Host-only finite typed positive Datalog reference. Not guest support or an authorization engine.
// Work units are logical operations, not a physical memory/CPU bound; input must already be bounded and decoded.
function evaluate(input, limits) {
  const invalid = reason => ({status:"invalid",reason});
  const exhausted = reason => ({status:"indeterminate",reason});
  const id = x => typeof x==="string" && /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,63}$/.test(x);
  const variable = x => typeof x==="string" && /^\?[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(x);
  const integer = x => Number.isSafeInteger(x) && x>=0;
  if (!limits || !["constants","relations","rules","facts","body","arity","work"].every(k=>integer(limits[k]))) return invalid("limits");
  if (!input || !["constants","relations","rules","facts"].every(k=>Array.isArray(input[k]))) return invalid("shape");
  for (const k of ["constants","relations","rules","facts"]) if(input[k].length>limits[k]) return exhausted(k);
  const types=new Map(), signatures=new Map(), db=new Map();
  let work=0, count=0;
  const spend=()=>{if(work>=limits.work) return false;work++;return true;};
  for(const c of input.constants) {
    if(!spend())return exhausted("work");
    if(!Array.isArray(c)||c.length!==2||!id(c[0])||!id(c[1])||types.has(c[0]))return invalid("constant");
    types.set(c[0],c[1]);
  }
  for(const r of input.relations) {
    if(!spend())return exhausted("work");
    if(!Array.isArray(r)||r.length!==2||!id(r[0])||!Array.isArray(r[1])||signatures.has(r[0]))return invalid("relation");
    if(r[1].length>limits.arity)return exhausted("arity");
    if(!r[1].every(id))return invalid("signature");
    signatures.set(r[0],r[1]);db.set(r[0],new Map());
  }
  const validateAtom=(atom,vars,head,allowVariables)=>{
    if(!Array.isArray(atom)||!signatures.has(atom[0]))return false;
    const sig=signatures.get(atom[0]);
    if(atom.length!==sig.length+1)return false;
    for(let i=1;i<atom.length;i++){
      const t=atom[i], expected=sig[i-1];
      if(variable(t)&&allowVariables){
        if(vars.has(t)){if(vars.get(t)!==expected)return false;}
        else {if(head)return false;vars.set(t,expected);}
      } else if(!types.has(t)||types.get(t)!==expected)return false;
    }
    return true;
  };
  const insert=(rel,tuple)=>{
    const map=db.get(rel), key=JSON.stringify(tuple);
    if(map.has(key))return 0;
    if(count>=limits.facts)return -1;
    map.set(key,tuple);count++;return 1;
  };
  for(const f of input.facts){
    if(!spend())return exhausted("work");
    if(!validateAtom(f,new Map(),false,false))return invalid("fact");
    if(insert(f[0],f.slice(1))<0)return exhausted("facts");
  }
  for(const r of input.rules){
    if(!spend())return exhausted("work");
    if(!r||!Array.isArray(r.body))return invalid("rule");
    if(r.body.length>limits.body)return exhausted("body");
    const vars=new Map();
    for(const a of r.body){if(!spend())return exhausted("work");if(!validateAtom(a,vars,false,true))return invalid("body atom");}
    if(!validateAtom(r.head,vars,true,true))return invalid("head atom");
  }
  // Evaluation order is independent of input ordering, including exhaustion.
  const rules=input.rules.slice().sort((a,b)=>{const x=JSON.stringify([a.head,a.body]),y=JSON.stringify([b.head,b.body]);return x<y?-1:x>y?1:0;});
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  let changed;
  do {
    if(!spend())return exhausted("work");
    changed=false;
    // Immutable relation snapshot for each round: no unbounded live iteration.
    const snapshot=new Map([...db].map(([r,m])=>[r,[...m].sort((a,b)=>cmp(a[0],b[0])).map(x=>x[1])]));
    for(const r of rules){
      if(!spend())return exhausted("work");
      // DFS by explicit stack; bounded by body and work, no recursive host stack.
      const stack=[{depth:0,env:new Map(),next:0}];
      while(stack.length){
        if(!spend())return exhausted("work");
        const frame=stack[stack.length-1];
        if(frame.depth===r.body.length){
          const args=r.head.slice(1).map(t=>variable(t)?frame.env.get(t):t);
          const added=insert(r.head[0],args);
          if(added<0)return exhausted("facts");
          changed ||= added===1;stack.pop();continue;
        }
        const atom=r.body[frame.depth], rows=snapshot.get(atom[0]);
        if(frame.next===rows.length){stack.pop();continue;}
        const row=rows[frame.next++], env=new Map(frame.env);
        let ok=true;
        for(let i=1;i<atom.length;i++){
          const term=atom[i],v=row[i-1];
          if(variable(term)){
            if(env.has(term)&&env.get(term)!==v){ok=false;break;}
            env.set(term,v);
          }else if(term!==v){ok=false;break;}
        }
        if(ok)stack.push({depth:frame.depth+1,env,next:0});
      }
    }
  }while(changed);
  const facts=[...db].flatMap(([rel,m])=>[...m.values()].map(t=>[rel,...t]));
  facts.sort((a,b)=>cmp(JSON.stringify(a),JSON.stringify(b)));
  return {status:"complete",facts,work};
}

function test(evaluate) {
  const assert=(x,msg)=>{if(!x)throw Error(msg);};
  const limits={constants:20,relations:10,rules:20,facts:100,body:5,arity:4,work:100000};
  const base={constants:[["a","Node"],["b","Node"],["c","Node"]],relations:[["edge",["Node","Node"]],["reach",["Node","Node"]]],rules:[{head:["reach","?x","?y"],body:[["edge","?x","?y"]]},{head:["reach","?x","?z"],body:[["reach","?x","?y"],["edge","?y","?z"]]}],facts:[]};
  let graphs=0,checks=0;
  for(let mask=0;mask<512;mask++){
    const reach=Array.from({length:3},()=>Array(3).fill(false)),facts=[];
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(mask&(1<<(i*3+j))){reach[i][j]=true;facts.push(["edge","abc"[i],"abc"[j]]);}
    for(let k=0;k<3;k++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)reach[i][j] ||= reach[i][k]&&reach[k][j];
    const out=evaluate({...base,facts},limits);assert(out.status==="complete","complete");
    const keys=new Set(out.facts.map(x=>JSON.stringify(x)));
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){assert(keys.has(JSON.stringify(["reach","abc"[i],"abc"[j]]))===reach[i][j],"closure");checks++;}
    const reversed=evaluate({...base,constants:base.constants.slice().reverse(),relations:base.relations.slice().reverse(),rules:base.rules.slice().reverse(),facts:facts.slice().reverse()},limits);
    assert(JSON.stringify(out)===JSON.stringify(reversed),"permutation");
    for(let i=0;i<9;i++)if(!(mask&(1<<i))){
      const larger=evaluate({...base,facts:[...facts,["edge","abc"[Math.floor(i/3)],"abc"[i%3]]]},limits);
      const sup=new Set(larger.facts.map(x=>JSON.stringify(x)));assert(out.facts.every(f=>sup.has(JSON.stringify(f))),"monotone");checks++;
    }
    graphs++;
  }
  const bad=[
    {...base,facts:[["edge","?x","a"]]},
    {...base,facts:[["edge","a","missing"]]},
    {...base,rules:[{head:["reach","?x","?y"],body:[["edge","?x","a"]]}]},
    {...base,constants:[...base.constants,["a","Other"]]},
    {...base,relations:[...base.relations,["edge",["Node"]]]},
    {...base,rules:[{head:["reach","?x","?y"],body:[["edge","?x","?y"],["unknown","?x"]]}]}
  ];
  for(const x of bad)assert(evaluate(x,limits).status==="invalid","malformed");
  for(const work of [0,1,10]){const out=evaluate({...base,facts:[["edge","a","b"]]}, {...limits,work});assert(out.status==="indeterminate"&&!Object.hasOwn(out,"facts"),"budget fail closed");}
  const capped=evaluate({...base,facts:[["edge","a","b"]]}, {...limits,facts:1});
  assert(capped.status==="indeterminate"&&!Object.hasOwn(capped,"facts"),"fact cap");
  return {graphs,closureAndMonotonicChecks:checks,permutationChecks:graphs,negativeCases:bad.length+4};
}

console.log(JSON.stringify(test(evaluate)));
export { evaluate };
