// Real native LLVM compiler -> IR -> object -> native executable.
// Runtime-free full-width ABI plus explicit string/stdio OS wrapper route.
// No interpreter fallback or zero-GC claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'5e4e24054ad99c06f717b66e040e1b9867f5a819',tree:'f7de31b8f5a879155117d30d91a527f20b38da23'};
assert.equal(process.platform,'linux');
assert.equal(process.arch,'x64');
assert.ok(process.env.ATTO_COMPILER_REPO,'ATTO_COMPILER_REPO is required');
assert.equal(process.env.LLVM_RELATIVE,undefined,'prebuilt override prohibited');
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const clang='clang';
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
const scratch=mkdtempSync(join(tmpdir(),'atto-llvm-patterns-'));
const rows=[];
try{
  const build=join(scratch,'build');
  checked(command('cmake',['-S',repo,'-B',build,'-DBUILD_TESTING=OFF','-DCMAKE_BUILD_TYPE=Release'],scratch,120000),'configure production LLVM');
  checked(command('cmake',['--build',build,'--target','oreslang-llvmc','--parallel','2'],scratch,600000),'build production LLVM');
  verifyCompiler();
  const compiler=join(build,'oreslang-llvmc');
  assert.ok(lstatSync(compiler).isFile());
  const digest=hash(readFileSync(compiler));
  const driver=join(root,'tests/design-pattern-llvm-entry.cpp');
  const driverDigest=hash(readFileSync(driver));
  const runtimeDir=join(repo,'src/main/cpp/oreslang/runtime');
  const runtimeSource=join(runtimeDir,'NativeStringRegion.c');
  const runtimeObject=join(scratch,'native-string-region.o');
  const runtimeSha=hash(readFileSync(runtimeSource));
  checked(command(clang,['-std=c11','-O2','-pthread','-c',runtimeSource,'-o',runtimeObject],scratch,60000),'compile production string region');
  const runtimeObjectSha=hash(readFileSync(runtimeObject));
  const compile=source=>command(compiler,['--target=host',source],scratch);
  function linkRun(id,ir,opt,stringRuntime=false){
    assert.match(ir,/^define\s+i64\s+@__oreslang_guest_main\(\)/m,'missing full-width guest entry');
    assert.match(ir,/^define\s+i32\s+@main\(\)/m,'missing OS wrapper');
    const assembly=join(scratch,id+'.ll'), object=join(scratch,id+'.o'), binary=join(scratch,id+'.bin'), resultPath=join(scratch,id+'.result');
    writeFileSync(assembly,ir,{flag:'wx'});
    checked(command(clang,['-'+opt,'-x','ir','-c',assembly,'-o',object],scratch,60000),'IR object compile');
    checked(command('objcopy',['--redefine-sym','main=atto_unused_os_main',object],scratch),'rename OS wrapper in object');
    const linkArgs=['-'+opt,'-std=c++17','-Wall','-Wextra','-Werror'];
    if(stringRuntime){
      assert.match(ir,/@ores_string_region_begin\(/,'expected compiler-owned region wrapper');
      assert.match(ir,/@ores_string_region_end\(/,'expected compiler-owned region cleanup');
      linkArgs.push('-DATTO_PATTERN_STRING_RUNTIME','-I'+runtimeDir);
    }
    linkArgs.push(driver,object);
    if(stringRuntime)linkArgs.push(runtimeObject,'-pthread');
    linkArgs.push('-o',binary);
    checked(command('clang++',linkArgs,scratch,60000),'native link');
    assert.ok(lstatSync(binary).isFile());
    const nativeDigest=hash(readFileSync(binary));
    const p=command(binary,[resultPath],scratch,10000);
    checked(p,'native guest');
    assert.equal(p.stderr,'','unexpected guest stderr');
    assert.ok(lstatSync(resultPath).isFile());
    const ret=readFileSync(resultPath,'utf8');
    assert.match(ret,/^-?(0|[1-9][0-9]*)\n$/,'invalid entry result');
    return {actual:{value:ret.trim(),stdout:p.stdout},native_sha256:nativeDigest,runtime:stringRuntime?'production-string-region':'runtime-free'};
  }
  // Preserve the compiler's own OS wrapper, including region begin/end and
  // range-checked 0..255 exit status, for the explicitly admitted string ABI.
  // This is not the full-width observer used for runtime-free cases.
  const stringRuntime=join(repo,'src/main/cpp/oreslang/runtime/NativeStringRegion.c');
  const stringRuntimeDigest=hash(readFileSync(stringRuntime));
  function runStringWrapper(id,ir,opt){
    assert.match(ir,/^define\s+i32\s+@main\(\)/m);
    assert.match(ir,/@ores_string_region_begin\(/);
    assert.match(ir,/@ores_string_region_end\(/);
    const imports=[...ir.matchAll(/^declare\b[^\n]*?@([A-Za-z0-9_.]+)\(/gm)].map(m=>m[1]);
    assert.ok(imports.every(name=>name.startsWith('llvm.')||[
      'ores_string_region_begin','ores_string_region_end','ores_string_literal',
      'ores_string_print','ores_string_panic_flush','ores_string_concat',
      'ores_string_equal','ores_string_from_i64','ores_string_from_bool',
      'ores_string_contains_literal'
    ].includes(name)),'runtime imports outside explicit string ABI');
    const input=join(scratch,id+'.ll'),binary=join(scratch,id+'.bin');
    writeFileSync(input,ir,{flag:'wx'});
    checked(command(clang,['-'+opt,'-x','ir',input,'-x','c','-std=c11',stringRuntime,'-pthread','-o',binary],scratch,60000),'string runtime native link');
    assert.ok(lstatSync(binary).isFile());
    const bytes=readFileSync(binary);
    assert.equal(bytes.subarray(0,4).toString('hex'),'7f454c46','not ELF');
    const p=command(binary,[],scratch,10000);
    assert.equal(p.error,undefined,'native wrapper process error');
    assert.equal(p.signal,null,'native wrapper terminated');
    assert.ok(Number.isInteger(p.status));
    assert.equal(p.stderr,'','unexpected guest stderr');
    return {actual:{value:String(p.status),stdout:p.stdout},native_sha256:hash(bytes),result_channel:'checked-os-exit-0-255',runtime_sha256:stringRuntimeDigest};
  }
  const bad=join(scratch,'negative.atto');
  writeFileSync(bad,'pub fnc main(): int { return missing_pattern_symbol; }');
  const neg=compile(bad);
  assert.equal(neg.error,undefined);
  assert.equal(neg.signal,null);
  assert.equal(neg.status,1,'undeclared symbol must reject');
  assert.equal(neg.stdout,'','negative emitted IR');
  assert.match(neg.stderr,/unknown|undeclared|undefined|unresolved|not declared/i);
  const good=join(scratch,'positive.atto');
  writeFileSync(good,'pub fnc main(): int { return 42; }');
  const control=checked(compile(good),'positive control');
  assert.deepEqual(linkRun('positive-control-O0',control,'O0').actual,{value:'42',stdout:''});
  assert.deepEqual(linkRun('positive-control-O2',control,'O2').actual,{value:'42',stdout:''});
  const range=join(scratch,'string-range-control.atto');
  writeFileSync(range,'pub fnc main(): int { stdio.println("range"); return 298; }');
  const rangeIR=checked(compile(range),'string exit-range control compile');
  for(const opt of ['O0','O2']){
    assert.deepEqual(runStringWrapper('string-range-control-'+opt,rangeIR,opt).actual,{value:'1',stdout:'range\n'});
  }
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
      assert.equal(p.stdout,'',c.id+': rejected source emitted IR');
      assert.ok(p.stderr.trim().length>0,'missing rejection diagnostic');
      rows.push({id:c.id,source_blob:c.blob,status:'COMPILER_REJECTED',diagnostic:p.stderr.trim()});
      continue;
    }
    const asm=checked(p,c.id+': compiler');
    assert.equal(p.stderr,'',c.id+': unexpected compiler stderr');
    assert.equal(checked(compile(local),c.id+': repeat compile'),asm,c.id+': nondeterministic IR');
    const expected={value:c.expected.value,stdout:c.expected.stdout};
    try {
      const results=['O0','O2'].map(opt=>{
        if(c.id==='logging-aspect'){
          assert.equal(expected.value,'42','string wrapper scope requires bounded exit oracle');
          return {opt,...linkRun(c.id+'-'+opt,asm,opt,true)};
        }
        return {opt,result_channel:'full-i64-observer',...linkRun(c.id+'-'+opt,asm,opt)};
      });
      rows.push({id:c.id,source_blob:c.blob,ir_sha256:hash(asm),results,expected,status:results.every(result=>JSON.stringify(result.actual)===JSON.stringify(expected))?'GUEST_MATCH':'GUEST_MISMATCH'});
    } catch(e){
      rows.push({id:c.id,source_blob:c.blob,ir_sha256:hash(asm),status:'NATIVE_LINK_OR_GUEST_FAILED',diagnostic:String(e.message)});
    }
    assert.equal(hash(readFileSync(compiler)),digest,'compiler binary changed');
  }
  verifyCompiler();
  assert.equal(hash(readFileSync(compiler)),digest,'compiler binary changed');
  assert.equal(hash(readFileSync(driver)),driverDigest,'entry driver changed');
  assert.equal(hash(readFileSync(stringRuntime)),stringRuntimeDigest,'string runtime changed');
  assert.equal(rows.length,51);
  const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.llvm-native-receipt.v1',backend:'llvm',target:'linux-x86_64-scalar-entry-with-scoped-string-runtime',string_exit_range_control:'REJECTED_298_WITH_STDOUT',optimization_modes:['O0','O2'],compiler_head:pin.head,compiler_tree:pin.tree,compiler_sha256:digest,driver_sha256:driverDigest,string_runtime_source_sha256:runtimeSha,string_runtime_object_sha256:runtimeObjectSha,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'REJECTED_NO_IR',positive_control:'GUEST_MATCH',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
