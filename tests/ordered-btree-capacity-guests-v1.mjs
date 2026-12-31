// Real compiler guest qualification for the positive-capacity arithmetic only.
// Run with exact public Rust and JS compiler source checkouts; no host map substitution.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [rs,js]=process.argv.slice(2).map(x=>resolve(x));
const {compileAttoScalarV1}=await import(pathToFileURL(join(js,'src/atto-scalar-v1.mjs')));
const rust=join(rs,'target/debug/attoc');
const dir=mkdtempSync(join(tmpdir(),'atto-btree-capacity-'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const cases=[[1,2,1],[1,32,1],[2,2,2],[5,6,1],[6,6,2],[11,6,3],[64,6,13],[256,6,52],[1024,6,205],[10000,6,2000],[65535,2,65535],[65535,6,13107],[65535,32,2115],[63,32,3],[64,32,3],[62,32,2]];
function run(bin,args){
 const r=spawnSync(bin,args,{cwd:dir,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
 assert.ifError(r.error);assert.equal(r.signal,null);return r;
}
try{
 for(const [i,[n,t,expected]] of cases.entries()){
   // Degree-specialized positive divisor avoids unsupported generic Rust division.
   // Both compilers receive identical source and a runtime parameter n.
   const source='fnc pool_nodes(int n): int { return 1 + (n - 1) / '+(t-1)+'; }\npub fnc main(): int { return pool_nodes('+n+'); }\n';
   const f=join(dir,'case'+i+'.atto'),w=join(dir,'case'+i+'.wasm');
   writeFileSync(f,source);
   const r=run(rust,[f,'-o',w]);assert.equal(r.status,0,r.stderr);
   const bytes=readFileSync(w);assert.ok(WebAssembly.validate(bytes));
   const module=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(module),[]);
   const instance=new WebAssembly.Instance(module,{});assert.equal(instance.exports.main(),BigInt(expected));
   if(instance.exports.panic_code)assert.equal(instance.exports.panic_code.value,0);
   const esm=compileAttoScalarV1(source);
   const guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));
   assert.equal(guest.main(),BigInt(expected));assert.equal(readFileSync(f,'utf8'),source);
   console.log(JSON.stringify({n,t,expected,source_sha256:hash(source),wasm_sha256:hash(bytes),esm_sha256:hash(esm)}));
 }
 const bad='pub fnc main(): int { return missing_pool_nodes(64, 6); }\n';
 const f=join(dir,'bad.atto'),w=join(dir,'bad.wasm');writeFileSync(f,bad);
 const r=run(rust,[f,'-o',w]);assert.notEqual(r.status,0);assert.ok(!existsSync(w));
 assert.throws(()=>compileAttoScalarV1(bad));
 // Known producer divergence: the generic helper is rejected by the pinned Rust
 // compiler even though its particular call has a nonzero divisor.
 const generic='fnc pool_nodes(int n, int t): int { return 1 + (n - 1) / (t - 1); }\npub fnc main(): int { return pool_nodes(64, 6); }\n';
 const gf=join(dir,'generic.atto'),gw=join(dir,'generic.wasm');writeFileSync(gf,generic);
 const gr=run(rust,[gf,'-o',gw]);assert.notEqual(gr.status,0);assert.ok(!existsSync(gw));
 assert.match(gr.stderr,/checked integer division requires a proven nonzero divisor/);
 const gem=compileAttoScalarV1(generic);const gg=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(gem));assert.equal(gg.main(),13n);
 console.log('BTREE_CAPACITY_GUEST_PAIR_PASS cases='+cases.length+' guest_runs='+cases.length*2+' compile_rejects=2 rust_generic_division_denial=1 js_generic_guest=1');
}finally{rmSync(dir,{recursive:true,force:true});}
