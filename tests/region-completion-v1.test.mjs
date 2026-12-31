import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
function runVectors(cases,mutant="none"){
 const result=[];
 for(const c of cases){
  let closed=false,reset=false;const slots=Array.from({length:2},()=>({owner:true,task:"none",msg:"none",final:false}));
  const actual=c.events.map(event=>{
   if(reset)return false;
   const [op,index]=event.split(":");const s=slots[Number(index)];
   if(op==="close"){if(closed)return false;closed=true;return true}
   if(op==="reset"){if(!closed||!(mutant==="partial"?slots.some(x=>x.final):slots.every(x=>x.final)))return false;reset=true;return true}
   if(!s)throw Error("unknown slot");
   switch(op){
    case "task":if((closed&&mutant!=="open")||!s.owner||s.task!=="none")return false;s.task="running";return true;
    case "cancel":if(s.task!=="running")return false;s.task="cancelled";return true;
    case "join":if(!["running","cancelled"].includes(s.task))return false;s.task="done";return true;
    case "reserve":if(closed||!s.owner||s.msg!=="none")return false;s.msg="escrow";return true;
    case "publish":if(s.msg!=="escrow")return false;s.msg="external";return true;
    case "abort":if(s.msg!=="escrow")return false;s.msg="done";return true;
    case "release":if(s.msg!=="external")return false;s.msg="done";return true;
    case "retire":if(!s.owner)return false;s.owner=false;return true;
    case "finalize":if(s.owner||s.final||s.task==="running"||(mutant!=="cancel"&&s.task==="cancelled")||s.msg==="external"||(mutant!=="escrow"&&s.msg==="escrow"))return false;s.final=true;return true;
    default:throw Error("unknown event: "+event);
   }
  });
  if(actual.length!==c.expected.length||actual.some((v,i)=>v!==c.expected[i]))result.push({id:c.id,actual,expected:c.expected});
 }
 return result;
}
const manifest=JSON.parse(readFileSync(new URL("../contracts/region-completion-v1.json",import.meta.url),"utf8"));
assert.equal(manifest.scope,"HOST_ONLY_REFERENCE");
assert.equal(manifest.backend_status,"NOT_EXECUTED");
assert.equal(manifest.cases.length,12);
assert.equal(new Set(manifest.cases.map(c=>c.id)).size,12);
for(const c of manifest.cases){assert.equal(c.events.length,c.expected.length);assert.ok(c.expected.every(x=>typeof x==="boolean"));}
assert.deepEqual(runVectors(manifest.cases),[]);
for(const m of ["partial","open","cancel","escrow"])assert.ok(runVectors(manifest.cases,m).length,"undetected "+m);
console.log("HOST_ONLY: 12 region completion traces, four rejected mutants; no compiler parity");
