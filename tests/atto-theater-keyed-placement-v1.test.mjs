import fs from 'node:fs';
function validate(m,base){
 const ids=Array.from({length:22},(_,i)=>"K"+String(i+1).padStart(2,"0"));
 const bs=["java","llvm","net","wasm","forge","cranelift","rs","js","hdl","atto","realtime"].sort();
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 assert(m.schema==="atto.theater-keyed-placement-targets/1","schema");
 assert(m.proposal==="https://github.com/atto-lang/atto-spec/pull/439","proposal");
 assert(m.baseline==="contracts/atto-theater-v1.json","baseline");
 assert(JSON.stringify(Object.keys(m).sort())===JSON.stringify(["schema","proposal","baseline","note","cases","backends"].sort()),"unexpected evidence fields");
 assert(Array.isArray(m.cases)&&JSON.stringify(m.cases.map(c=>c.id))===JSON.stringify(ids),"case identity/order");
 const oldIds=new Set(base.cases.map(c=>c.id));
 for(const c of m.cases){
  assert(JSON.stringify(Object.keys(c).sort())===JSON.stringify(["id","phase","stimulus","assertion","relatedV1","status"].sort()),"unexpected case evidence");
  assert(["local","portable","distributed","profile"].includes(c.phase),"phase");
  assert(typeof c.stimulus==="string"&&c.stimulus.trim()&&typeof c.assertion==="string"&&c.assertion.trim(),"empty target");
  assert(c.relatedV1===null||oldIds.has(c.relatedV1),"unknown baseline dependency");
  assert(c.status==="NOT_EXECUTED","unverified case evidence");
 }
 assert(JSON.stringify(Object.keys(m.backends).sort())===JSON.stringify(bs),"backend roster");
 // atto-runtime.wasm was renamed from atto-source.wasm (runtime host, not a compiler).
 for(const b of bs){const r=m.backends[b];assert(Object.keys(r).length===2&&r.repository===(b==="wasm"?"atto-lang/atto-runtime.wasm":"atto-lang/atto-source."+b)&&r.status==="NOT_EXECUTED","unverified backend evidence");}
 return {targets:ids.length,backends:bs.length,cells:ids.length*bs.length};
}
function selftest(m,base){
 const result=validate(m,base);
 const bad=[
 a=>a.cases.pop(),a=>a.cases[1].id="K01",a=>a.cases[0].status="PASS",
 a=>a.backends.java.status="PASS",a=>delete a.backends.hdl,
 a=>a.backends.rs.repository="other/repo",a=>a.cases[0].relatedV1="nonexistent",
 a=>a.receipts=[{}],a=>a.cases[0].receipt={},a=>a.cases[0].assertion="",
 a=>a.proposal="https://example.invalid",a=>a.cases[0].phase="unknown"
 ];
 for(const change of bad){const copy=JSON.parse(JSON.stringify(m));change(copy);let refused=false;try{validate(copy,base)}catch{refused=true}if(!refused)throw Error("mutated target registry accepted");}
 return {...result,negativeMutations:bad.length};
}
const m=JSON.parse(fs.readFileSync(new URL('../contracts/atto-theater-keyed-placement-v1.json',import.meta.url),'utf8'));
const base=JSON.parse(fs.readFileSync(new URL('../contracts/atto-theater-v1.json',import.meta.url),'utf8'));
console.log(JSON.stringify(selftest(m,base)));
