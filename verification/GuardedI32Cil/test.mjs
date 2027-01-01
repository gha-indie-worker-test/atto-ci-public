import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const raw=readFileSync(new URL('./checked-i32-guarded-guest-v1.json',import.meta.url));
assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'feb5b7b3ddeb226af4a96005c87be33821390470');
const f=JSON.parse(raw),compiler=resolve(process.argv[2]),host=resolve(process.argv[3]);
const dir=mkdtempSync(join(tmpdir(),'cil-i32-'));let id=0;
const run=(args)=>{const r=spawnSync('dotnet',args,{encoding:'utf8',timeout:40000,maxBuffer:1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
function emit(source,mode){const file=join(dir,'guest'+(++id)+'.atto'),dll=file+'.dll';writeFileSync(file,source);return {dll,r:run([compiler,mode?'--static-checked-i32-cil-v1':'--checked-i32-cil-v1',file,dll])};}
function compile(source,mode){const {dll,r}=emit(source,mode);assert.equal(r.status,0,r.stderr);assert.ok(existsSync(dll));return dll;}
function execute(dll,vectors){const r=run([host,dll,...vectors.map(String)]);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');return r.stdout.trim().split(/\r?\n/);}
try{
for (const [name, spell] of [
  ["i32", source => source],
  ["int32", source => source.replace(/\bi32\b/g, "int32")],
  ["mixed", source => source.replace("main(i32 ", "main(int32 ")],
]) {
  console.log("checked integer spelling", name);
  let values=0,traps=0,denials=0;
  for(const c of f.positive)for(const mode of [false,true]){const dll=compile(spell(c.source),mode);assert.deepEqual(execute(dll,f.vectors),c.expected.map(String),c.id);values+=f.vectors.length;}
  for(const c of f.negative){const dll=compile(spell(c.source),false);assert.deepEqual(execute(dll,[c.overflowWitness]),['OVERFLOW'],c.id);traps++;const d=emit(spell(c.source),true);assert.equal(d.r.status,2,c.id);assert.ok(!existsSync(d.dll));assert.match(d.r.stderr,/E_CHECKED_I32_UNPROVEN/);denials++;}
  assert.deepEqual([values,traps,denials],[180,8,8]);
  for(const source of ['pub fnc main(int x): i32 { return x; }','pub fnc main(i32 x): i32 { return missing; }','pub fnc main(i32 x): i32 { const i32 x = 1; return x; }','pub fnc main(i32 x): i32 { return 2147483648; }','pub fnc main(i32 x): i32 { return '+ '('.repeat(34)+'x'+')'.repeat(34)+'; }'])for(const mode of [false,true]){const d=emit(spell(source),mode);assert.equal(d.r.status,2);assert.ok(!existsSync(d.dll));assert.match(d.r.stderr,/E_CHECKED_I32_SOURCE/);}
  console.log('NET_GUARDED_I32_CIL_PASS values=180 traps=8 static_denials=8 source_denials=10');
}
}finally{rmSync(dir,{recursive:true,force:true});}
