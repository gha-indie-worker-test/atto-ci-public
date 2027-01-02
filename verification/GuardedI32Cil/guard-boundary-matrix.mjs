import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const raw=readFileSync(new URL('./checked-i32-guard-boundary-matrix-v1.json',import.meta.url));
assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'55976da3e81412321747a07e8318585d3fa3c340');
const f=JSON.parse(raw),compiler=resolve(process.argv[2]),host=resolve(process.argv[3]);
const dir=mkdtempSync(join(tmpdir(),'cil-i32-'));let id=0;
const run=(args)=>{const r=spawnSync('dotnet',args,{encoding:'utf8',timeout:40000,maxBuffer:1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
function emit(source,mode){const file=join(dir,'guest'+(++id)+'.atto'),dll=file+'.dll';writeFileSync(file,source);return {dll,r:run([compiler,mode?'--static-checked-i32-cil-v1':'--checked-i32-cil-v1',file,dll])};}
function compile(source,mode){const {dll,r}=emit(source,mode);assert.equal(r.status,0,r.stderr);assert.ok(existsSync(dll));return dll;}
function execute(dll,vectors){const r=run([host,dll,...vectors.map(String)]);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');return r.stdout.trim().split(/\r?\n/);}
try {
  let values=0,traps=0,denials=0;
  assert.equal(f.cases.length,12);assert.equal(f.vectors.length,15);
  for(const c of f.cases){
    assert.equal(c.expected.length,f.vectors.length);
    for(const mode of [false,true]){
      if(mode&&c.staticAdmission==='E_CHECKED_I32_UNPROVEN'){
        const d=emit(c.source,true);assert.equal(d.r.status,2,c.id);
        assert.ok(!existsSync(d.dll));assert.match(d.r.stderr,/E_CHECKED_I32_UNPROVEN/);
        denials++;continue;
      }
      const dll=compile(c.source,mode);
      const expected=c.expected.map(x=>x==='CHECKED_OVERFLOW'?'OVERFLOW':String(x));
      assert.deepEqual(execute(dll,f.vectors),expected,c.id+' static='+mode);
      for(const x of expected){
        if(x==='OVERFLOW'){assert.equal(mode,false);traps++;}else values++;
      }
    }
  }
  assert.deepEqual([values,traps,denials],[327,3,2]);
  console.log('NET_I32_GUARD_MATRIX_PASS values='+values+' traps='+traps+' static_denials='+denials);
} finally {rmSync(dir,{recursive:true,force:true});}
