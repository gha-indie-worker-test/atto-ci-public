// Bounded declaration-vector guard. Distinct names AND positions are required.
// Model only: tokensSame and trusted checker ordinal allocation are assumptions.
// No resolver attestation, hash-collision or implementation refinement claim.
const source=[{name:0,pos:0,ret:0},{name:1,pos:1,ret:1},{name:2,pos:2,ret:0}];
const eq=(a,b)=>a.name===b.name&&a.pos===b.pos&&a.ret===b.ret;
const domain=[];
for(let name=0;name<3;name++)for(let pos=0;pos<3;pos++)for(let ret=0;ret<2;ret++)domain.push({name,pos,ret});
function admit(lowered,checked,tokensSame,mutant=""){
 if(!tokensSame&&mutant!=="ignore-tokens")return false;
 if(lowered.length!==source.length||checked.length!==source.length)return false;
 if(new Set(lowered.map(x=>x.name)).size!==source.length||new Set(lowered.map(x=>x.pos)).size!==source.length)return false;
 if(mutant==="unordered"){
  if(!source.every(s=>lowered.some(l=>eq(s,l))))return false;
 }else if(!lowered.every((d,i)=>d.name===source[i].name&&d.ret===source[i].ret&&(mutant==="ignore-position"||d.pos===source[i].pos)))return false;
 return checked.every((c,i)=>c.name===lowered[i].name&&c.ret===lowered[i].ret);
}
function oracle(lowered,checked,tokensSame){
 if(!tokensSame||lowered.length!==3||checked.length!==3)return false;
 // Independent relation: every source descriptor must occur exactly once,
 // in the same ordinal, and checked slot must project that descriptor.
 const correspondence=source.map((s,i)=>lowered.flatMap((l,j)=>eq(s,l)&&checked[j].name===s.name&&checked[j].ret===s.ret?[j]:[]));
 return correspondence.every((js,i)=>js.length===1&&js[0]===i);
}
let cases=0,accepted=0;const mutants={"ignore-tokens":0,"ignore-position":0,"unordered":0};
for(const a of domain)for(const b of domain)for(const c of domain){
 const lowered=[a,b,c];
 // Every checked slot may independently claim any name and return type.
 for(let code=0;code<216;code++){
  let n=code;const checked=Array.from({length:3},()=>{const x=n%6;n=Math.floor(n/6);return {name:Math.floor(x/2),ret:x%2};});
  for(const tokensSame of [false,true]){
   const expected=oracle(lowered,checked,tokensSame),actual=admit(lowered,checked,tokensSame);
   if(actual!==expected)throw Error("ordinal correspondence disagreement");
   cases++;if(actual)accepted++;
   for(const m of Object.keys(mutants))if(admit(lowered,checked,tokensSame,m)!==expected)mutants[m]++;
  }
 }
}
const controls=[[],source.slice(0,2),[...source,source[0]]];
for(const l of controls)if(admit(l,source,true)||admit(source,l,true))throw Error("length control");
if(cases!==2519424||accepted!==1||Object.values(mutants).some(n=>!n))throw Error("coverage");
console.log(JSON.stringify({cases,accepted,denied:cases-accepted,lengthControls:6,mutants}));
