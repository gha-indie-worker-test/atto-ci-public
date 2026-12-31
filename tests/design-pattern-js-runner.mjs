// Production JS program-v2 compiler, exact source and emitted ESM execution.
// Restricted trusted test corpus; no worker sandbox or full AOT/GC claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'d879ca4ee1475869afaa49d9b4b9a63f3afeb2ab',tree:'51d1d3ad1ef4f8eb96a2c7b49b4c18106587fb29'};
assert.ok(process.env.ATTO_COMPILER_REPO,'ATTO_COMPILER_REPO required');
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const run=(cmd,args,cwd,timeout=15000)=>spawnSync(cmd,args,{cwd,encoding:'utf8',timeout,maxBuffer:4<<20});
function checked(p,label){assert.equal(p.error,undefined,label);assert.equal(p.signal,null,label);assert.equal(p.status,0,label+': '+p.stderr);return p.stdout;}
const git=(dir,...args)=>checked(run('git',['-C',dir,...args],dir),'git').trim();
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function verify(){assert.equal(git(repo,'rev-parse','HEAD'),pin.head);assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'');}
verify();assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'');
assert.equal(manifest.cases.length,51);assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
const scratch=mkdtempSync(join(tmpdir(),'atto-js-patterns-'));
const driver=join(root,'tests/design-pattern-js-driver.mjs');
const rows=[];
try{
  const compile=(input,output)=>run(process.execPath,[driver,'compile',repo,input,output],scratch);
  const invoke=(output)=>JSON.parse(checked(run(process.execPath,[driver,'execute',output],scratch),'ESM guest'));
  const bad=join(scratch,'bad.atto'),badOut=join(scratch,'bad.mjs');
  writeFileSync(bad,'pub fnc main(): int { return ; }');
  const rejected=compile(bad,badOut);assert.equal(rejected.error,undefined);assert.equal(rejected.signal,null);assert.equal(rejected.status,2);assert.throws(()=>lstatSync(badOut),{code:'ENOENT'});
  const good=join(scratch,'good.atto'),goodOut=join(scratch,'good.mjs');
  writeFileSync(good,'pub fnc main(): int { return 42; }');
  checked(compile(good,goodOut),'positive control');assert.deepEqual(invoke(goodOut),{value:'42',stdout:''});
  for(const c of manifest.cases){
    assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
    const source=join(root,'fixtures/design-pattern-guests-v1',c.path);
    assert.ok(lstatSync(source).isFile()&&realpathSync(source)===resolve(source));
    const bytes=readFileSync(source);assert.equal(blob(bytes),c.blob);
    const input=join(scratch,c.path),output=join(scratch,c.id+'.mjs'),second=join(scratch,c.id+'.repeat.mjs');
    writeFileSync(input,bytes,{flag:'wx'});
    const p=compile(input,output);assert.equal(p.error,undefined);assert.equal(p.signal,null);
    if(p.status===2){assert.throws(()=>lstatSync(output),{code:'ENOENT'});rows.push({id:c.id,source_blob:c.blob,status:'COMPILER_REJECTED',diagnostic:p.stderr.trim()});continue;}
    checked(p,c.id+' compile');checked(compile(input,second),c.id+' repeat compile');
    const emitted=readFileSync(output);assert.deepEqual(readFileSync(second),emitted,c.id+' nondeterministic ESM');
    const expected={value:c.expected.value,stdout:c.expected.stdout};
    try{const actual=invoke(output);rows.push({id:c.id,source_blob:c.blob,esm_sha256:sha(emitted),expected,actual,status:JSON.stringify(actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH'});}
    catch(e){rows.push({id:c.id,source_blob:c.blob,esm_sha256:sha(emitted),status:'GUEST_FAILED',diagnostic:String(e.message)});}
  }
  verify();assert.equal(rows.length,51);
  const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.js-esm-receipt.v1',backend:'js',compiler_head:pin.head,compiler_tree:pin.tree,compiler_entry_sha256:sha(readFileSync(join(repo,'src/program-v2.mjs'))),fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),node:process.version,positive_control:'GUEST_MATCH',negative_control:'REJECTED_NO_ARTIFACT',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
