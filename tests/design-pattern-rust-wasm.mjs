// Real source-to-Wasm guest runner, invoked manually or by an admitted CI runner.
// Does not certify native machine code, zero GC, browser isolation or other backends.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'be1db3b02c1c3c754f8b8e943cfbc1ad7c4563b1',tree:'16b294c0c9c4dcab477b682d2f130df8abef68b0'};
assert.ok(process.env.ATTO_COMPILER_REPO,'ATTO_COMPILER_REPO is required');
assert.equal(process.env.ATTOC_RELATIVE,undefined,'prebuilt compiler override prohibited');
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const command=(program,args,cwd,timeout=30000)=>spawnSync(program,args,{cwd,encoding:'utf8',timeout,maxBuffer:4<<20});
function checked(p,label){
  assert.equal(p.error,undefined,label+': process error');
  assert.equal(p.signal,null,label+': terminated');
  assert.equal(p.status,0,label+': '+p.stderr);
  return p.stdout;
}
const git=(dir,...args)=>checked(command('git',['-C',dir,...args],dir,10000),'git').trim();
function verifyCompiler(){
  assert.equal(git(repo,'rev-parse','HEAD'),pin.head,'wrong compiler commit');
  assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree,'wrong compiler tree');
  assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'','dirty compiler checkout');
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
verifyCompiler();
assert.equal(manifest.cases.length,51);
assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
const scratch=mkdtempSync(join(tmpdir(),'atto-pattern-guests-'));
const rows=[];
try{
  checked(command('cargo',['build','--locked','--release','--bin','attoc','--target-dir',join(scratch,'target')],repo,600000),'fresh Rust build');
  verifyCompiler();
  const compiler=join(scratch,'target','release','attoc');
  assert.ok(lstatSync(compiler).isFile());
  const digest=hash(readFileSync(compiler));
  const compile=(source,output)=>command(compiler,[source,'-o',output],scratch);
  function runGuest(output){
    assert.ok(lstatSync(output).isFile(),'missing generated guest');
    const result=checked(command(process.execPath,['--max-old-space-size=128',join(root,'tests/design-pattern-wasm-guest.mjs'),output],scratch,10000),'guest execution');
    return JSON.parse(result);
  }
  // Pinned legacy compiler fixture tests/fixtures/fail/01-val-reassign.atto.
  // Deliberately exercise semantic immutability, not newer set grammar.
  const bad=join(scratch,'immutable-rebind.atto'), badOut=join(scratch,'immutable-rebind.wasm');
  writeFileSync(bad,'pub fnc main(): int { val x = 7; x = 8; return x; }',{flag:'wx'});
  const rejected=compile(bad,badOut);
  assert.equal(rejected.error,undefined);
  assert.equal(rejected.signal,null);
  assert.equal(rejected.status,1,'invalid source must be a compiler rejection');
  assert.match(rejected.stderr,/\bE_IMMUTABLE\b/);
  assert.equal(existsSync(badOut),false,'invalid source emitted guest');
  // Positive control also checks compiler recovery.
  const good=join(scratch,'control.atto'), goodOut=join(scratch,'control.wasm');
  writeFileSync(good,'pub fnc main(): int { return 42; }');
  checked(compile(good,goodOut),'positive recovery control');
  assert.deepEqual(runGuest(goodOut),{value:'42',stdout:''});
  for(const c of manifest.cases){
    assert.match(c.id,/^[a-z0-9-]+$/);
    assert.equal(c.path,c.id+'.atto');
    const source=join(root,'fixtures/design-pattern-guests-v1',c.path);
    assert.ok(lstatSync(source).isFile() && realpathSync(source)===resolve(source));
    const bytes=readFileSync(source);
    assert.equal(blob(bytes),c.blob,c.id+': source blob mismatch');
    const local=join(scratch,c.path), output=join(scratch,c.id+'.wasm');
    writeFileSync(local,bytes,{flag:'wx'});
    const p=compile(local,output);
    assert.equal(p.error,undefined,c.id+': compiler process error');
    assert.equal(p.signal,null,c.id+': compiler terminated');
    if(p.status===1){
      assert.match(p.stderr,/E_[A-Z0-9_]+/);
      assert.equal(existsSync(output),false,c.id+': rejected source produced guest');
      rows.push({id:c.id,source_blob:c.blob,status:'COMPILER_REJECTED',diagnostic:p.stderr.trim()});
      continue;
    }
    checked(p,c.id+': compiler');
    const first=readFileSync(output), second=join(scratch,c.id+'.repeat.wasm');
    checked(compile(local,second),c.id+': repeat compile');
    assert.deepEqual(readFileSync(second),first,c.id+': nondeterministic artifact');
    try {
      const actual=runGuest(output);
      const expected={value:c.expected.value,stdout:c.expected.stdout};
      rows.push({id:c.id,source_blob:c.blob,artifact_sha256:hash(first),status:JSON.stringify(actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH',expected,actual});
    } catch(e){
      rows.push({id:c.id,source_blob:c.blob,artifact_sha256:hash(first),status:'GUEST_FAILED',diagnostic:String(e.message)});
    }
    assert.equal(hash(readFileSync(compiler)),digest,'compiler binary changed');
  }
  verifyCompiler();
  assert.equal(hash(readFileSync(compiler)),digest,'compiler binary changed');
  assert.equal(rows.length,51);
  const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.rust-wasm-receipt.v1',backend:'rs-wasm',compiler_host:'native',compiler_head:pin.head,compiler_tree:pin.tree,compiler_sha256:digest,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'REJECTED_NO_ARTIFACT',negative_source_blob:'59e2273d0c97caf739d05a125b450e9f7a013e82',positive_control:'GUEST_MATCH',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
