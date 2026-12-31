// Bounded direct-CIL slot admission and immutable capture reference model. Not compiler execution.
function verify(){
  const initial={slots:[],locals:[-1,-1],aliases:[null,null],variants:0};
  const key=s=>JSON.stringify(s);
  const acts=[];
  for(let i=0;i<2;i++){
    for(let v=0;v<2;v++)for(const op of ["let","set"])acts.push({op,i,v});
    for(const j of [0,1])for(const op of ["bind","alias"])acts.push({op,i,j});
  }
  // Observable source semantics use values, not implementation slot indices.
  function abstract(s){return {locals:s.locals.map(i=>i<0?-1:s.slots[i]),aliases:s.aliases.map(a=>a===null?null:a.map(i=>s.slots[i]))};}
  function model(s,a,mutant){
    const t={slots:[...s.slots],locals:[...s.locals],aliases:s.aliases.map(x=>x===null?null:[...x]),variants:0};
    if(a.op==="let"||a.op==="set"){
      if(a.op==="set"&&s.locals[a.i]<0)return null;
      if(s.slots.length>=4&&mutant!=="overbudget")return null;
      if(mutant==="overwrite"&&s.locals[a.i]>=0)t.slots[s.locals[a.i]]=a.v;
      else{t.locals[a.i]=t.slots.length;t.slots.push(a.v);}
    }else{
      if(s.aliases[a.i]!==null)return null;
      if(a.op==="bind"){
        if(s.locals[a.j]<0||s.slots.length>=4&&mutant!=="overbudget")return null;
        t.aliases[a.i]=[t.slots.length];t.slots.push(s.slots[s.locals[a.j]]);
      }else{
        if(s.aliases[a.j]===null)return null;
        t.aliases[a.i]=[...s.aliases[a.j]];
        if(mutant==="alias_alloc"){t.slots.push(t.slots[t.aliases[a.i][0]]);}
      }
    }return t;
  }
  function expect(s,a){
    const t=abstract(s);
    if(a.op==="let"||a.op==="set"){if(a.op==="set"&&t.locals[a.i]<0||s.slots.length>=4)return null;t.locals[a.i]=a.v;}
    else {if(t.aliases[a.i]!==null)return null;
      if(a.op==="bind"){if(t.locals[a.j]<0||s.slots.length>=4)return null;t.aliases[a.i]=[t.locals[a.j]];}
      else{if(t.aliases[a.j]===null)return null;t.aliases[a.i]=[...t.aliases[a.j]];}}
    return t;
  }
  function explore(mutant){
    const q=[initial],seen=new Set([key(initial)]);let edges=0,denied=0;
    for(let k=0;k<q.length;k++){const s=q[k];
      for(const a of acts){const expected=expect(s,a),t=model(s,a,mutant);
        if((expected===null)!==(t===null))return {violation:"admission",states:seen.size};
        if(!t){denied++;continue;}edges++;
        if(key(abstract(t))!==key(expected))return {violation:"snapshot",states:seen.size};
        const delta=a.op==="alias"?0:1;
        if(t.slots.length!==s.slots.length+delta||t.slots.length>4)return {violation:"slot budget",states:seen.size};
        const id=key(t);if(!seen.has(id)){seen.add(id);q.push(t);}
      }
    }return {states:seen.size,edges,denied,violation:null};
  }
  let direct=0,admitted=0;for(let c=0;c<=9;c++)for(let o=0;o<=9;o++)for(let stored=0;stored<=4;stored++){
    const spec=c>=1&&c+o<=8;
    const lowering=c>0&&c<=8&&o<=8-c;
    if(spec!==lowering)throw Error("arity refinement");direct++;if(spec)admitted++;
  }
  const baseline=explore("none"),mutants=["overbudget","overwrite","alias_alloc"].map(m=>({mutant:m,...explore(m)}));
  if(baseline.violation||mutants.some(m=>!m.violation))throw Error("model failed");
  return {baseline,mutants,direct,admitted};
}
console.log(JSON.stringify(verify(),null,2));

import './contextual-java-slot-budget-model-v1.mjs';
