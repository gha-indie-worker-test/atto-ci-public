// Backend-neutral lexical binding policy reference. Not compiler refinement.
function verify(){
 const kinds=["VAL","CONST","LET"], widths=["int","i8","unknown"], names=["x","y"];
 const entries=[];for(const name of names)for(const kind of kinds)for(const width of widths)entries.push({name,kind,width});
 function oracle(outer,inner,name){const last=[...outer.map(x=>({...x,local:false})),...inner.map(x=>({...x,local:true}))].reverse().find(x=>x.name===name);return !!last&&last.local&&last.width==="int"&&last.kind!=="LET";}
 function candidate(outer,inner,name,mutant){const env=new Map(outer.map(x=>[x.name,x]));const local=new Map();for(const x of inner){local.set(x.name,x);env.set(x.name,x);}const b=(mutant==="first"?inner.find(x=>x.name===name):local.get(name))??(mutant==="outer"?env.get(name):null);return !!b&&(mutant==="narrow"||b.width==="int")&&(mutant==="mutable"||b.kind==="VAL"||(mutant!=="valOnly"&&b.kind==="CONST"));}
 let cases=0,accepted=0;const counts={first:0,outer:0,narrow:0,mutable:0,valOnly:0};
 function walk(outer,inner,depth){for(const name of names){const expected=oracle(outer,inner,name);if(candidate(outer,inner,name,"")!==expected)throw Error("lexical policy disagreement");for(const m of Object.keys(counts))if(candidate(outer,inner,name,m)!==expected)counts[m]++;cases++;if(expected)accepted++;}if(depth)for(const b of entries)walk(outer,[...inner,b],depth-1);}
 for(const outer of [[],...entries.map(x=>[x])])walk(outer,[],3);
 if(Object.values(counts).some(x=>!x))throw Error("missing mutation witness");
 return {cases,accepted,rejected:cases-accepted,mutants:counts,scope:"ABSTRACT_LEXICAL_POLICY_ONLY"};
}
console.log(JSON.stringify(verify()));
