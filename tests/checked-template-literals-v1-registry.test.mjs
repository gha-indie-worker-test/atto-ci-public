import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('../contracts/checked-template-literals-v1.json',import.meta.url),'utf8'));
function verify(r){
 if(r.status!=="TARGET_ONLY"||Object.values(r.backends).length!==9||Object.values(r.backends).some(x=>x!=="NOT_EXECUTED"))throw Error("unverified backend promotion");
 const ids=new Set();
 let lex=0;
 for(const c of r.cases){
   if(ids.has(c.id)||c.evidence!=="NOT_EXECUTED"||!c.source||!["scan","parse","provider"].includes(c.stage)||!["ACCEPT","REJECT"].includes(c.outcome))throw Error("invalid case "+c.id);
   ids.add(c.id);
   if(c.outcome==="REJECT"&&!c.diagnostic)throw Error("missing diagnostic "+c.id);
   if(c.stage!=="scan")continue;
   const m=/^(\|+)(['"`])/.exec(c.source);
   if(!m)throw Error("missing opener "+c.id);
   const n=m[1].length;
   const body=c.source.slice(m[0].length);
   const i=body.search(new RegExp(m[2]+"\\|{"+n+"}(?!\\|)"));
   const d=n>32?"E_RAW_FENCE_LIMIT":i<0?"E_UNTERMINATED_RAW_STRING":null;
   if(d!==null){if(c.outcome!=="REJECT"||c.diagnostic!==d)throw Error("wrong negative "+c.id);}
   else if(c.outcome!=="ACCEPT"||body.slice(0,i)!==c.payload||i+1+n!==body.length)throw Error("wrong payload "+c.id);
   lex++;
 }
 return {cases:ids.size,lexicalModelCases:lex,parserTargets:r.cases.filter(c=>c.stage==="parse").length,providerTargets:r.cases.filter(c=>c.stage==="provider").length};
}
test('target inventory and raw boundary model only',()=>assert.deepEqual(verify(registry),{"cases":36,"lexicalModelCases":14,"parserTargets":12,"providerTargets":10}));
test('reject false promotion, payload drift, duplicate IDs and missing diagnostics',()=>{for(const corrupt of [r=>r.backends.java="PASS",r=>r.cases[0].payload+="!",r=>r.cases[0].evidence="PASS",r=>r.cases[1].id=r.cases[0].id,r=>delete r.cases.find(c=>c.outcome==="REJECT").diagnostic]){const copy=structuredClone(registry);corrupt(copy);assert.throws(()=>verify(copy));}});
