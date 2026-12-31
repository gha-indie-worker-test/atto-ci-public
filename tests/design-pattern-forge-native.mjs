// Real native Forge production CLI -> assembly -> linked executable.
// Only scalar entrypoint ABI. No interpreter fallback or zero-GC claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'44a1f3f53755f46ad609f5571c4df6ce8af3edf0',tree:'9b7d54468f20c198e38548bbeab7840d8f1f95df'};
assert.equal(process.platform,'linux');
assert.equal(process.arch,'x64');
assert.ok(process.env.ATTO_COMPILER_REPO,'ATTO_COMPILER_REPO is required');
assert.equal(process.env.FORGE_RELATIVE,undefined,'prebuilt override prohibited');
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const cxx='c++';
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
assert.equal(manifest.cases.length,51);
assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'','dirty corpus checkout');
verifyCompiler();
const scratch=mkdtempSync(join(tmpdir(),'atto-forge-patterns-'));
const rows=[];
try{
  const build=join(scratch,'build');
  checked(command('cmake',['-S',repo,'-B',build,'-DBUILD_TESTING=OFF','-DCMAKE_BUILD_TYPE=Release'],scratch,120000),'configure production Forge');
  checked(command('cmake',['--build',build,'--target','oresforge','--parallel','2'],scratch,600000),'build production Forge');
  verifyCompiler();
  const compiler=join(build,'oresforge');
  assert.ok(lstatSync(compiler).isFile());
  const digest=hash(readFileSync(compiler));
  const driver=join(root,'tests/design-pattern-forge-entry.cpp');
  const driverDigest=hash(readFileSync(driver));
  const compile=source=>command(compiler,['emit-call-asm','x86_64',source],scratch);
  function linkRun(id,asm){
    assert.ok(asm.trim().length>0,'empty emitted assembly');
    const assembly=join(scratch,id+'.s'), binary=join(scratch,id+'.bin'), resultPath=join(scratch,id+'.result');
    writeFileSync(assembly,asm,{flag:'wx'});
    checked(command(cxx,['-std=c++20','-Wall','-Wextra','-Werror','-x','assembler',assembly,'-x','c++',driver,'-o',binary],scratch,60000),'native link');
    assert.ok(lstatSync(binary).isFile());
    const nativeDigest=hash(readFileSync(binary));
    const p=command(binary,[resultPath],scratch,10000);
    checked(p,'native guest');
    assert.equal(p.stderr,'','unexpected guest stderr');
    assert.ok(lstatSync(resultPath).isFile());
    const ret=readFileSync(resultPath,'utf8');
    assert.match(ret,/^-?(0|[1-9][0-9]*)\n$/,'invalid entry result');
    return {actual:{value:ret.trim(),stdout:p.stdout},native_sha256:nativeDigest};
  }
  const bad=join(scratch,'negative.atto');
  writeFileSync(bad,'pub fnc main(): int { if 1 then return 1; fi return 42; }');
  const neg=compile(bad);
  assert.equal(neg.error,undefined);
  assert.equal(neg.signal,null);
  assert.equal(neg.status,1,'invalid boolean condition must reject');
  assert.equal(neg.stdout,'','negative emitted assembly');
  assert.match(neg.stderr,/^oresforge:/);
  const good=join(scratch,'positive.atto');
  writeFileSync(good,'pub fnc main(): int { return 42; }');
  const control=checked(compile(good),'positive control');
  assert.deepEqual(linkRun('positive-control',control).actual,{value:'42',stdout:''});
  for(const c of manifest.cases){
    assert.match(c.id,/^[a-z0-9-]+$/);
    assert.equal(c.path,c.id+'.atto');
    const source=join(root,'fixtures/design-pattern-guests-v1',c.path);
    assert.ok(lstatSync(source).isFile() && realpathSync(source)===resolve(source));
    const bytes=readFileSync(source);
    assert.equal(blob(bytes),c.blob,c.id+': source blob mismatch');
    const local=join(scratch,c.path);
    writeFileSync(local,bytes,{flag:'wx'});
    const p=compile(local);
    assert.equal(p.error,undefined,c.id+': compiler process error');
    assert.equal(p.signal,null,c.id+': compiler terminated');
    if(p.status===1){
      assert.equal(p.stdout,'',c.id+': rejected source emitted assembly');
      assert.match(p.stderr,/^oresforge:/);
      rows.push({id:c.id,source_blob:c.blob,status:'COMPILER_REJECTED',diagnostic:p.stderr.trim()});
      continue;
    }
    const asm=checked(p,c.id+': compiler');
    assert.equal(p.stderr,'',c.id+': unexpected compiler stderr');
    assert.equal(checked(compile(local),c.id+': repeat compile'),asm,c.id+': nondeterministic assembly');
    const expected={value:c.expected.value,stdout:c.expected.stdout};
    try {
      const result=linkRun(c.id,asm);
      rows.push({id:c.id,source_blob:c.blob,assembly_sha256:hash(asm),...result,expected,status:JSON.stringify(result.actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH'});
    } catch(e){
      rows.push({id:c.id,source_blob:c.blob,assembly_sha256:hash(asm),status:'NATIVE_LINK_OR_GUEST_FAILED',diagnostic:String(e.message)});
    }
    assert.equal(hash(readFileSync(compiler)),digest,'compiler binary changed');
  }
  verifyCompiler();
  assert.equal(hash(readFileSync(compiler)),digest,'compiler binary changed');
  assert.equal(hash(readFileSync(driver)),driverDigest,'entry driver changed');
  assert.equal(rows.length,51);
  const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.forge-native-receipt.v1',backend:'forge',target:'linux-x86_64-scalar-entry',compiler_head:pin.head,compiler_tree:pin.tree,compiler_sha256:digest,driver_sha256:driverDigest,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'REJECTED_NO_ASSEMBLY',positive_control:'GUEST_MATCH',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
