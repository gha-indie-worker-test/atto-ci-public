// Compiles actual Atto source with runtime scalar parameters. Only a degree-2 full node.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [rs,js]=process.argv.slice(2).map(x=>resolve(x));
const {compileProgramV2}=await import(pathToFileURL(join(js,'src/program-v2.mjs')));
const {compileBoundedSequenceV1}=await import(pathToFileURL(join(js,'src/bounded-sequence-v1.mjs')));
const rust=join(rs,'target/debug/attoc'),dir=mkdtempSync(join(tmpdir(),'atto-btree-node-'));
let count=0,storage=0,rejects=0,traps=0;
const ints=[-9223372036854775808n,-2n,-1n,0n,1n,2n,9223372036854775807n];
function compile(source){
 const f=join(dir,'guest.atto'),w=join(dir,'guest.wasm');rmSync(w,{force:true});writeFileSync(f,source);
 const r=spawnSync(rust,[f,'-o',w],{encoding:'utf8',timeout:60000});
 assert.ifError(r.error);assert.equal(r.signal,null);return {r,w};
}
async function scalar(source,want){
 const {r,w}=compile(source);assert.equal(r.status,0,r.stderr);const bytes=readFileSync(w);
 const m=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(m),[]);
 const x=new WebAssembly.Instance(m,{}).exports;assert.equal(x.main(),want);if(x.panic_code)assert.equal(x.panic_code.value,0);
 const esm=compileProgramV2(source);const j=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));assert.equal(j.main(),want);++count;
}
const rank='fnc node_rank(int a, int b, int c, int q): int { return q <= b ? (q <= a ? 0 : 1) : (q <= c ? 2 : 3); }\n';
async function cells(selected,ops,want,status=0){
 const source='fnc selector(): int { return '+selected+'; } pub fnc main(): void { val Array<int> slots = [-2, 0, 2]; val int index = selector(); '+ops+' return; }';
 const {r,w}=compile(source);assert.equal(r.status,0,r.stderr);const m=new WebAssembly.Module(readFileSync(w));
 assert.ok(!WebAssembly.Module.exports(m).some(x=>x.kind==='memory'));
 let out=[];const x=new WebAssembly.Instance(m,{atto:{print_i64:n=>out.push(n),print_newline:()=>{}}}).exports;
 if(status)assert.throws(()=>x.main(),WebAssembly.RuntimeError);else x.main();
 assert.equal(x.panic_code.value,status);assert.deepEqual(out,want);
 const esm=compileBoundedSequenceV1(source,{allowStdio:true});const j=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));
 out=[];assert.equal(j.main(v=>out.push(v)),status);assert.deepEqual(out,want);
 if(status)++traps;else ++storage;
}
try{
 for(let i=0;i<ints.length;i++)for(let j=i+1;j<ints.length;j++)for(let k=j+1;k<ints.length;k++){
  const ks=[ints[i],ints[j],ints[k]];
  for(const q of ints){const want=BigInt(ks.filter(x=>x<q).length);await scalar(rank+'pub fnc main(): int { return node_rank('+[...ks,q].join(', ')+'); }',want);}
 }
 for(let j=0;j<3;j++)await cells(j,'stdio.println(slots[index]); slots[index] = 7; stdio.println(slots[index]);',[[-2n,0n,2n][j],7n]);
 for(const j of [-1n,3n,4294967296n,9223372036854775807n])await cells(j,'slots[index] = 7; stdio.println(slots[0]);',[],10);
 const bad='pub fnc main(): int { return node_rank(1,2,3,4); }';const {r,w}=compile(bad);assert.notEqual(r.status,0);assert.ok(!existsSync(w));assert.throws(()=>compileProgramV2(bad));rejects+=2;
 const keyword='fnc node_rank(int a, int b, int c, int q): int { return if q <= b then (if q <= a then 0 else 1 fi) else (if q <= c then 2 else 3 fi) fi; } pub fnc main(): int { return node_rank(1,2,3,2); }';
 const kw=compile(keyword);assert.equal(kw.r.status,0,kw.r.stderr);const kwm=new WebAssembly.Module(readFileSync(kw.w));assert.equal(new WebAssembly.Instance(kwm,{}).exports.main(),1n);assert.throws(()=>compileProgramV2(keyword),/expected ;, found q/);
 console.log('BTREE_NODE_GUEST_PASS rank_cases='+count+' storage_cases='+storage+' trap_cases='+traps+' compile_rejects='+rejects);
}finally{rmSync(dir,{recursive:true,force:true});}
