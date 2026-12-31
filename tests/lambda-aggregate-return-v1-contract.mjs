// HOST_ONLY fixture structure and receipt-state controls. Not a compiler.
import {readFileSync} from "node:fs";
function verify(c){
  const fail=m=>{throw Error(m)};
  const ids=new Set(), expectedProfiles="atto cranelift forge hdl java js llvm net realtime rs wasm".split(" ");
  if(c.status!=="TARGET_NOT_EXECUTED"||c.authority_blob!=="35ef528f8d65a1b7abcba8800f91bd1b4722a5d3")fail("authority/status");
  if(JSON.stringify(c.profiles.map(p=>p.backend).sort())!==JSON.stringify(expectedProfiles)||c.profiles.some(p=>p.status!=="NOT_EXECUTED"))fail("profile coverage or false receipt");
  let yes=0,no=0;
  const lookup=new Map;
  for(const v of c.vectors){
    if(ids.has(v.id)||!v.source.startsWith("pub fnc main(): int {\n")||!v.source.endsWith("}\n"))fail("fixture identity: "+v.id);
    ids.add(v.id);lookup.set(v.id,v);
    if(v.expect.outcome==="guest"&&v.expect.exit===42)yes++;
    else if(v.expect.outcome==="reject"&&v.expect.artifact===false&&v.expect.diagnostic)no++;
    else fail("outcome: "+v.id);
  }
  if(yes!==12||no!==8)fail("case counts");
  for(const [positive,negative] of [["explicit-empty-map","ungrouped-empty-map"],["fat-entry-map","ungrouped-nonempty-map"]]){
    const p=lookup.get(positive),n=lookup.get(negative);
    if(!p||!n)fail("missing grouped/ungrouped contrast");
    const body=p.source.match(/-> \((\{[^\n]*\})\);/);
    if(!body)fail("grouped map spelling");
    const nBody=n.source.match(/-> (\{[^\n]*\});/);
    if(!nBody)fail("ungrouped spelling");
    if(positive==="explicit-empty-map"&&body[1]!==nBody[1])fail("empty contrast");
  }
  for(const id of ["dot-empty-tuple","bar-empty-tuple","one-unit-tuple","explicit-unit","explicit-map-not-record","explicit-unit-not-tuple","singleton-unit-not-empty-tuple","block-not-map"])if(!lookup.has(id))fail("missing type contrast "+id);
  return {positive:yes,negative:no,profiles:expectedProfiles.length,cells:(yes+no)*expectedProfiles.length};
}
const c=JSON.parse(readFileSync(new URL("../conformance/lambda-aggregate-return-v1.json",import.meta.url),"utf8"));
console.log(JSON.stringify(verify(c)));
let detected=0;
for(const mutate of [c=>{c.profiles[0].status="PASS"},c=>{c.vectors.push(c.vectors[0])},c=>{c.vectors.find(v=>v.id==="ungrouped-empty-map").expect.artifact=true},c=>{c.vectors.find(v=>v.id==="explicit-empty-map").source=c.vectors.find(v=>v.id==="explicit-empty-map").source.replace("({=>})","{=>}")}]){const copy=JSON.parse(JSON.stringify(c));mutate(copy);try{verify(copy)}catch{detected++;continue}throw Error("mutation not caught")}
if(detected!==4)throw Error("mutation coverage");
console.log("4/4 fixture integrity mutation controls detected");
