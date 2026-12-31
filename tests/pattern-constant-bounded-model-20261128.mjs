// Bounded finite-domain MODEL ONLY; not Atto source, compiler, or guest evidence.
// Models pure, validated scalar descriptors, not grammar, coverage admission, or runtime captures.
function boundedPatternModel() {
  const domain=[["int",-1],["int",0],["int",5],["int",6],["bool",false],["bool",true],["string","5"],["string","x"]];
  const atoms=[{k:"lit",t:"int",v:5},{k:"lit",t:"int",v:0},{k:"lit",t:"bool",v:true},{k:"lit",t:"string",v:"5"},{k:"type",t:"int"},{k:"type",t:"bool"},{k:"type",t:"string"},{k:"members",t:"int",vs:[-1,6]}];
  const require=(ok,msg)=>{if(!ok)throw Error(msg)};
  function ref(p,s){switch(p.k){case "lit":return p.t===s[0]&&p.v===s[1];case "type":return p.t===s[0];case "members":return p.t===s[0]&&p.vs.includes(s[1]);default:throw Error("unknown node")}}
  function lower(ps,s){const types=new Set(),values=new Map();for(const p of ps){if(p.k==="type")types.add(p.t);else if(p.k==="lit"||p.k==="members"){if(!values.has(p.t))values.set(p.t,new Set());for(const v of p.k==="lit"?[p.v]:p.vs)values.get(p.t).add(v);}else throw Error("unknown node");}return types.has(s[0])||!!values.get(s[0])?.has(s[1]);}
  const sets=[];for(const a of atoms){sets.push([a]);for(const b of atoms){sets.push([a,b]);for(const c of atoms)sets.push([a,b,c]);}}
  let membership=0,dispatch=0;const mutants=[0,0,0];
  for(const ps of sets)for(const s of domain){const want=ps.some(p=>ref(p,s));require(lower(ps,s)===want,"lower mismatch");membership++;
    if(ps.every(p=>ref(p,s))!==want)mutants[0]++;
    if(ps.some(p=>p.k==="lit"?String(p.v)===String(s[1]):ref(p,s))!==want)mutants[1]++;
    for(const guard of [false,true]){let subjectReads=0,guardReads=0,bodies=0;const get=()=>{subjectReads++;return s};const subject=get();let result=0;if(lower(ps,subject)){guardReads++;if(guard){bodies++;result=42;}}if(!bodies)bodies++;
      require(result===(want&&guard?42:0)&&subjectReads===1&&guardReads===Number(want)&&bodies===1,"dispatch mismatch");dispatch++;
      if((want?42:0)!==result)mutants[2]++;
    }
  }
  require(mutants.every(n=>n>0),"mutant survived");
  return {sets:sets.length,subjects:domain.length,membership,dispatch,mutants};
}
console.log(JSON.stringify(boundedPatternModel()));
