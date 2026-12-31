import test from 'node:test';
import {readFileSync} from 'node:fs';
function validate(r){
 const categories={syntax:5,matching:8,errors:7,ownership:5,proof:10};
 const profiles=["java","llvm","net","wasm","forge","rs","js","cranelift","hdl","wasmtime","atto","mini","realtime"];
 const ids=["constructor","mixed-array","bare-regex","operand-type","once","full","no-substring","no-coercion","empty-positive","empty-negative","unicode","normalization","search","constant-invalid","dynamic-invalid","unsupported-backreference","unsupported-lookaround","compile-budget","match-budget","composite-budget","retain","capture-empty","capture-lifetime","binding","fragment-separation","overlap","disjoint","subset","not-subset","coverage","unknown","guarded","ordered","dynamic","witness"].map(s=>"regex-bang-"+s);
 const demand=(v)=>{if(!v)throw Error("invalid target registry");};
 demand(r.version===1&&r.kind==="TARGET_ONLY"&&r.contract==="https://github.com/atto-lang/atto-spec/pull/852");
 demand(Array.isArray(r.cases)&&r.cases.length===ids.length&&Array.isArray(r.profiles)&&r.profiles.length===profiles.length);
 demand(new Set(r.cases.map(c=>c.id)).size===ids.length&&ids.every(id=>r.cases.some(c=>c.id===id)));
 demand(new Set(r.profiles.map(c=>c.profile)).size===profiles.length&&profiles.every(id=>r.profiles.some(c=>c.profile===id)));
 demand(r.cases.every(c=>Object.hasOwn(categories,c.category)&&c.status==="NOT_EXECUTED"&&typeof c.target==="string"&&c.target.trim().length>0));
 for(const [cat,n] of Object.entries(categories))demand(r.cases.filter(c=>c.category===cat).length===n);
 demand(r.profiles.every(p=>p.status==="NOT_EXECUTED"&&typeof p.note==="string"&&p.note.trim().length>0));
 demand(r.cases.find(c=>c.id==="regex-bang-ordered").target.includes("explicit match first")&&r.cases.find(c=>c.id==="regex-bang-ordered").target.includes("ordinary match retains disjointness and exhaustiveness"));
 const expectedFull=[["a|ab","ab",true],["ab|a","ab",true],["a+?","aaa",true],["(?:|a)","a",true],["a*?","",true],["a*?","aaa",true],["a|ab","abc",false],["a+?","ba",false],["a+","",false],["😀|😀a","😀a",true],["😀|😀a","😀b",false],["é","é",false],["[a-z]+","abc",true],["[a-z]+","1abc",false]];
 const actualFull=r.cases.find(c=>c.id==="regex-bang-full").examples;
 demand(Array.isArray(actualFull)&&actualFull.length===expectedFull.length);
 demand(actualFull.every((e,i)=>e.status==="NOT_EXECUTED"&&e.source===expectedFull[i][0]&&e.input===expectedFull[i][1]&&e.expected===expectedFull[i][2]));
 demand(typeof r.admission==="string"&&r.admission.includes("positive control")&&r.admission.includes("exact compiler head/tree")&&r.admission.includes("zero-step"));
}
function testRegistry(r){
 validate(r);
 const mutations=[
 x=>x.kind="PASS", x=>x.version=2,x=>x.contract="unrelated",
 x=>x.cases.pop(),x=>x.cases[0].id=x.cases[1].id,x=>x.cases[0].status="PASS",x=>x.cases[0].target="",x=>x.cases[0].category="matching",
 x=>x.profiles.pop(),x=>x.profiles[0].profile=x.profiles[1].profile,x=>x.profiles[0].status="PASS",x=>x.profiles[0].note="",x=>x.admission="pass",
 x=>x.cases.find(c=>c.id==="regex-bang-unknown").id="regex-bang-optional",
 x=>x.cases.find(c=>c.id==="regex-bang-match-budget").status="SKIPPED",
 x=>x.cases.find(c=>c.id==="regex-bang-ordered").target="ordinary match silently selects first",
 x=>x.cases.find(c=>c.id==="regex-bang-full").examples[0].expected=false,
 x=>x.cases.find(c=>c.id==="regex-bang-full").examples[0].status="PASS",
 x=>x.cases.find(c=>c.id==="regex-bang-full").examples.pop()
 ];
 for(const mutate of mutations){const copy=JSON.parse(JSON.stringify(r));mutate(copy);let rejected=false;try{validate(copy);}catch(e){rejected=true;}if(!rejected)throw Error("mutation admitted");}
 return {targets:r.cases.length,profiles:r.profiles.length,rejectedMutations:mutations.length};
}
test('regex! target registry is complete and non-promoting',()=>{console.log(testRegistry(JSON.parse(readFileSync(new URL('../contracts/regex-bang-patterns-v1.json',import.meta.url),'utf8'))));});
