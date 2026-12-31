// HOST ONLY: closed two-field tagged row reference, not compiler or guest.
import assert from "node:assert/strict";
const values=[null,{kind:"int",v:0},{kind:"int",v:1},{kind:"bool",v:false},{kind:"none"}];
const fields=["x","y"], ops=["present","int","zero","one","none"];
const subjects=values.flatMap(x=>values.map(y=>({x,y})));
const atoms=fields.flatMap(f=>ops.map(op=>({f,op})));
const patterns=[...atoms.map(a=>[a]),...atoms.flatMap(a=>atoms.filter(b=>b.f!==a.f).map(b=>[a,b]))];
const truth={present:[false,true,true,true,true],int:[false,true,true,false,false],zero:[false,true,false,false,false],one:[false,false,true,false,false],none:[false,false,false,false,true]};
function apply(row,pattern,valid,mutant=""){
  const events=[];
  if(!valid && mutant!=="skip-root") return {result:"fault",events};
  for(const {f,op} of pattern){
    events.push("presence:"+f);
    const v=row[f];
    if(v===null){if(mutant==="missing-as-none"&&op==="none")continue;return {result:"miss",events};}
    if(op==="present"){if(mutant==="project-presence")events.push("read:"+f);continue;}
    events.push("read:"+f);
    const yes=op==="int"?v.kind==="int":op==="zero"?v.kind==="int"&&v.v===0:op==="one"?v.kind==="int"&&v.v===1:v.kind==="none";
    if(!yes && mutant!=="ignore-conjunct")return {result:"miss",events};
  }
  return {result:"hit",events};
}
function oracle(row,pattern,valid){
  if(!valid)return {result:"fault",events:[]};
  const accepted=pattern.map(({f,op})=>truth[op][values.indexOf(row[f])]);
  const first=accepted.indexOf(false);
  const reached=first===-1?pattern:pattern.slice(0,first+1);
  return {result:first===-1?"hit":"miss",events:reached.flatMap(({f,op})=>row[f]!==null&&op!=="present"?["presence:"+f,"read:"+f]:["presence:"+f])};
}
const mutants={"skip-root":0,"missing-as-none":0,"project-presence":0,"ignore-conjunct":0};
let cases=0;
for(const row of subjects)for(const pattern of patterns)for(const valid of [false,true]){
  const expected=oracle(row,pattern,valid);
  assert.deepEqual(apply(row,pattern,valid),expected);
  for(const m of Object.keys(mutants))if(JSON.stringify(apply(row,pattern,valid,m))!==JSON.stringify(expected))mutants[m]++;
  cases++;
}
for(const n of Object.values(mutants))assert.ok(n>0);
console.log(JSON.stringify({subjects:subjects.length,patterns:patterns.length,cases,mutants}));
