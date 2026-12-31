// Actual LLVM->wasm32 bridge and production isolated core host.
// Not a second independent source compiler. No guest stdout capability in this profile.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const compilerPin={"head":"5e4e24054ad99c06f717b66e040e1b9867f5a819","tree":"f7de31b8f5a879155117d30d91a527f20b38da23"},hostPin={"head":"b9ff9ae774f2ccc1623dce1b23ffecb5a36b55a3","tree":"ed77307124f1ee47bb2f788f522491ccab8c7236"};
assert.ok(process.env.ATTO_COMPILER_REPO && process.env.ATTO_WASM_REPO);
const compilerRepo=realpathSync(process.env.ATTO_COMPILER_REPO),hostRepo=realpathSync(process.env.ATTO_WASM_REPO);
const cmd=(program,args,cwd,timeout=30000)=>spawnSync(program,args,{cwd,encoding:'utf8',timeout,maxBuffer:8<<20});
function checked(p,label){assert.equal(p.error,undefined,label);assert.equal(p.signal,null,label);assert.equal(p.status,0,label+': '+p.stderr);return p.stdout;}
const git=(dir,...args)=>checked(cmd('git',['-C',dir,...args],dir),'git').trim();
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function verify(){for(const [repo,pin] of [[compilerRepo,compilerPin],[hostRepo,hostPin]]){assert.equal(git(repo,'rev-parse','HEAD'),pin.head);assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'');}assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'');}
verify();assert.equal(manifest.cases.length,51);
const scratch=mkdtempSync(join(tmpdir(),'atto-llvm-wasm-patterns-'));
const rows=[];
try{
  const build=join(scratch,'build');
  checked(cmd('cmake',['-S',compilerRepo,'-B',build,'-DBUILD_TESTING=OFF','-DCMAKE_BUILD_TYPE=Release'],scratch,120000),'configure LLVM');
  checked(cmd('cmake',['--build',build,'--target','oreslang-llvmc','--parallel','2'],scratch,600000),'build LLVM');
  const compiler=join(build,'oreslang-llvmc'),compilerSha256=hash(readFileSync(compiler));
  const bridgePath=join(hostRepo,'scripts/compile-ores.mjs'),hostPath=join(hostRepo,'src/isolated-runner.mjs');
  const {compileOresToWasm}=await import(pathToFileURL(bridgePath).href);
  const {runIsolatedCoreGuest}=await import(pathToFileURL(hostPath).href);
  const bridge=(source,output)=>compileOresToWasm({compiler,source,output,compilerSha256,operatorProfile:'canonical-i64-v5',clang:'clang'});
  const bad=join(scratch,'bad.atto'),badOut=join(scratch,'bad.wasm');
  writeFileSync(bad,'pub fnc main(): int { return missing_pattern_symbol; }');
  await assert.rejects(()=>bridge(bad,badOut));assert.equal(existsSync(badOut),false);
  const good=join(scratch,'good.atto'),goodOut=join(scratch,'good.wasm');
  writeFileSync(good,'pub fnc main(): int { return 42; }');
  await bridge(good,goodOut);
  const goodBytes=readFileSync(goodOut);
  const control=await runIsolatedCoreGuest(goodBytes,{expectedSha256:hash(goodBytes),timeoutMs:2000});
  assert.equal(control.value,42n);
  for(const c of manifest.cases){
    assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
    const source=join(root,'fixtures/design-pattern-guests-v1',c.path);
    assert.ok(lstatSync(source).isFile()&&realpathSync(source)===resolve(source));
    const bytes=readFileSync(source);assert.equal(blob(bytes),c.blob);
    const local=join(scratch,c.path),out=join(scratch,c.id+'.wasm'),repeat=join(scratch,c.id+'.repeat.wasm');
    writeFileSync(local,bytes,{flag:'wx'});
    try{await bridge(local,out);}
    catch(e){assert.equal(existsSync(out),false,'rejected source published an artifact');rows.push({id:c.id,source_blob:c.blob,status:'BRIDGE_REJECTED_OR_BUILD_FAILED',diagnostic:String(e.message).slice(0,4000)});continue;}
    const wasm=readFileSync(out),digest=hash(wasm);
    await bridge(local,repeat);assert.deepEqual(readFileSync(repeat),wasm,'nondeterministic Wasm');
    try{
      const g=await runIsolatedCoreGuest(wasm,{expectedSha256:digest,timeoutMs:2000});
      const actual={value:String(g.value),stdout:''},expected={value:c.expected.value,stdout:c.expected.stdout};
      rows.push({id:c.id,source_blob:c.blob,wasm_sha256:digest,actual,expected,status:JSON.stringify(actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH'});
    }catch(e){rows.push({id:c.id,source_blob:c.blob,wasm_sha256:digest,status:'HOST_REJECTED_OR_GUEST_FAILED',diagnostic:String(e.message)});}
  }
  verify();assert.equal(hash(readFileSync(compiler)),compilerSha256);assert.equal(rows.length,51);
  const matched=rows.filter(r=>r.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.llvm-wasm-bridge-receipt.v1',backend:'wasm',compiler_head:compilerPin.head,compiler_tree:compilerPin.tree,host_head:hostPin.head,host_tree:hostPin.tree,compiler_sha256:compilerSha256,bridge_sha256:hash(readFileSync(bridgePath)),host_entry_sha256:hash(readFileSync(hostPath)),fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),positive_control:'GUEST_MATCH',negative_control:'REJECTED_NO_ARTIFACT',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
