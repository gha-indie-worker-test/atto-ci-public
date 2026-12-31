// Standalone report wire reference. Metadata match never grants authority.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {strict as assert} from "node:assert";
const backends=["rs","java","llvm","forge","wasm","net","cranelift","js"];
const keys=["backend","lock_sha256","artifact_sha256","runtime_abi","memory_abi","version","source_commit","host","target","effective_stack_bytes","effective_continuation_bytes","effective_heap32_bytes","guest_aot","guest_zero_gc"];
const MAX=(1n<<64n)-1n,HEAP=1n<<32n;
const token=s=>s.length<=128&&/^[a-z0-9](?:[a-z0-9_.+\-]*[a-z0-9])?$/.test(s);
const digest=(s,n)=>s.length===n&&/^[0-9a-f]+$/.test(s)&&/[1-9a-f]/.test(s);
function number(s){if(s.length>20||!/^(0|[1-9][0-9]*)$/.test(s))return null;const n=BigInt(s);return n<=MAX?n:null;}
function parse(bytes){
 if(!bytes.length||bytes.length>2048||bytes.at(-1)!==10||bytes.some(c=>c>127||c===13))return null;
 const lines=bytes.toString("ascii").split("\n");
 if(lines.length!==16||lines[0]!=="atto-backend-report-v1"||lines[15]!=="")return null;
 const f=[];
 for(let i=0;i<keys.length;i++){const p=keys[i]+"=";if(!lines[i+1].startsWith(p))return null;f.push(lines[i+1].slice(p.length));}
 if(!backends.includes(f[0])||!digest(f[1],64)||!digest(f[2],64)||!digest(f[6],40)||![3,4,5,7,8].every(i=>token(f[i])))return null;
 const nums=f.slice(9,12).map(number);
 if(nums.includes(null)||nums[2]>HEAP||nums[0]+nums[1]+nums[2]>MAX)return null;
 if(!f.slice(12).every(s=>s==="true"||s==="false"))return null;
 return f;
}
function compare(e,a){return e.slice(0,12).every((x,i)=>x===a[i])&&[12,13].every(i=>e[i]!=="true"||a[i]==="true")?"MATCH":"MISMATCH";}
const dir=process.argv[2];assert.ok(dir,"fixture directory required");
const totals={MATCH:0,MISMATCH:0,INVALID:0};
for(const b of backends){let expected;const rows=readFileSync(join(dir,b+".tsv"),"ascii").trimEnd().split("\n");assert.equal(rows.length,34);
 for(let i=0;i<rows.length;i++){const cols=rows[i].split("\t");assert.equal(cols.length,3);const [name,want,hex]=cols;assert.match(hex,/^(?:[0-9a-f]{2})+$/);
 const actual=parse(Buffer.from(hex,"hex"));if(i===0){assert.equal(name,"exact");assert.equal(actual?.[0],b);expected=actual;}
 const got=actual?compare(expected,actual):"INVALID";assert.equal(got,want,b+"/"+name);totals[got]++;}
}
assert.deepEqual(totals,{MATCH:8,MISMATCH:112,INVALID:152});
console.log("NODE cases=272 match=8 mismatch=112 invalid=152 execution_authority=none");
