// Fresh Java backend launcher: check source then execute actual linked guest.
// Exit status is sufficient ONLY for this corpus's expected value 42.
// A Native Image launcher is not evidence of independent guest native AOT.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,readdirSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve,delimiter,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const mode=process.argv[2];
const strict=mode==='jvm-strict-standalone';
const pin=strict?{head:'230d14e732ffddc8b58bf7e4ba3c590f04daafe6',tree:'0e776c7e5ec0d1a5f8a975fe2145aaece6faae39'}:{head:'f1698af42b908058d1ae09957e2c4bf3fe370f8d',tree:'052811b8ea1fe98879e09f90842113bd623dac02'};
assert.ok(['jvm','native-image-launcher','jvm-strict-standalone'].includes(mode),'choose jvm, jvm-strict-standalone or native-image-launcher');
assert.ok(process.env.ATTO_COMPILER_REPO,'ATTO_COMPILER_REPO required');
assert.equal(process.env.ORESLANG_JAVA_BINARY,undefined,'prebuilt override prohibited');
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const command=(program,args,cwd,timeout=90000)=>spawnSync(program,args,{cwd,encoding:'utf8',timeout,maxBuffer:4<<20});
function checked(p,label){
  assert.equal(p.error,undefined,label+': process error');
  assert.equal(p.signal,null,label+': terminated');
  assert.equal(p.status,0,label+': '+p.stderr);
  return p.stdout;
}
const git=(dir,...args)=>checked(command('git',['-C',dir,...args],dir,10000),'git').trim();
function verify(){
  assert.equal(git(repo,'rev-parse','HEAD'),pin.head);
  assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);
  assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'','dirty compiler tree');
  assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'','dirty corpus tree');
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function treeDigest(dir){
  const files=[];
  function walk(path,prefix=''){
    for(const name of readdirSync(path).sort()){
      const full=join(path,name), rel=prefix+name, stat=lstatSync(full);
      if(stat.isDirectory())walk(full,rel+'/');
      else {assert.ok(stat.isFile(),'nonregular build output');files.push([rel,hash(readFileSync(full))]);}
    }
  }
  walk(dir);
  assert.ok(files.length>0,'empty classes tree');
  return hash(JSON.stringify(files));
}
verify();
assert.equal(manifest.cases.length,51);
assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
const scratch=mkdtempSync(join(tmpdir(),'atto-java-patterns-'));
const rows=[];
try{
  // Clean before building: no stale classes, launcher or generated sources.
  const buildArgs=['-B','-ntp','-DskipTests'];
  if(mode==='native-image-launcher')buildArgs.push('-Pnative-aot','-Dnative.image.optimization=-O0');
  checked(command('mvn',[...buildArgs,'clean','package'],repo,2400000),'fresh Java backend build');
  verify();
  let invoke, fingerprint;
  if(mode==='jvm'||strict){
    const cpPath=join(scratch,'classpath.txt');
    checked(command('mvn',['-B','-ntp','-q','dependency:build-classpath','-Dmdep.outputFile='+cpPath],repo,300000),'resolve Maven classpath');
    const deps=readFileSync(cpPath,'utf8').trim().split(delimiter);
    assert.ok(deps.length>0 && deps.every(x=>isAbsolute(x)&&lstatSync(x).isFile()),'invalid dependency classpath');
    const classes=join(repo,'target','classes');
    fingerprint=()=>hash(JSON.stringify({classes:treeDigest(classes),dependencies:deps.map(p=>[p,hash(readFileSync(p))])}));
    invoke=(source,check,id)=>command('java',['-XX:+UnlockExperimentalVMOptions','-XX:+EnableJVMCI','--sun-misc-unsafe-memory-access=allow','--enable-native-access=ALL-UNNAMED','-Dpolyglot.log.file='+join(scratch,id+'.engine.log'),'-cp',[classes,...deps].join(delimiter),'dev.oreslang.launcher.OresMain',...(check?['--check']:[]),...(source?[...(strict?['--strict-atto-standalone']:[]),source]:['--build-info'])],repo);
  }else{
    const launcher=join(repo,'target','ores-aot');
    assert.ok(lstatSync(launcher).isFile(),'missing Native Image launcher');
    fingerprint=()=>hash(readFileSync(launcher));
    invoke=(source,check,id)=>command(launcher,[...(check?['--check']:[]),...(source?[source]:['--build-info'])],repo);
  }
  const digest=fingerprint();
  const info=JSON.parse(checked(invoke(null,false,'build-info'),'launcher build info'));
  assert.equal(info.full_guest_aot_proven,false,'unexpected guest AOT metadata: require independent evidence');
  assert.equal(info.zero_guest_tracing_gc_proven,false,'unexpected guest GC metadata: require independent evidence');
  if(mode==='native-image-launcher'){
    assert.equal(info.build_mode,'aot');
    assert.equal(info.guest_execution,'interpreter-no-jit');
  }
  function observe(p,label){
    assert.equal(p.error,undefined,label+': process error');
    assert.equal(p.signal,null,label+': terminated');
    assert.ok(Number.isInteger(p.status),label+': no exit status');
  }
  function expectGuest(source,id,stdout){
    const p=invoke(source,false,id);
    observe(p,id);
    assert.equal(p.status,42,id+': guest exit status');
    assert.equal(p.stdout,stdout,id+': stdout');
    assert.equal(p.stderr,'',id+': unexpected stderr');
  }
  const bad=join(scratch,'immutable-rebind.atto');
  writeFileSync(bad,'pub fnc main(): int { const x = 1; set x = 42; return x; }');
  const neg=invoke(bad,true,'negative');
  observe(neg,'negative control');
  assert.equal(neg.status,1,'immutable rebind must fail source check');
  assert.match(neg.stderr,/immutable|read.only|const|rebind|assign/i);
  assert.equal(neg.stdout,'','negative unexpectedly wrote stdout');
  const good=join(scratch,'control.atto');
  writeFileSync(good,'pub fnc main(): int { return 42; }');
  checked(invoke(good,true,'control-check'),'positive source check');
  expectGuest(good,'control','');
  if(strict){
    const nested=join(scratch,'nested-conditional.atto');
    writeFileSync(nested,'pub fnc main(): int { do if true then if false { return 7; } fi if true { return 42; } return 0; }');
    checked(invoke(nested,true,'nested-check'),'strict nested conditional check');
    expectGuest(nested,'nested','');
  }
  // Prevent a 298 -> 42 POSIX exit-status truncation false positive.
  const wrap=join(scratch,'out-of-range.atto');
  writeFileSync(wrap,'pub fnc main(): int { return 298; }');
  const overflowExit=invoke(wrap,false,'out-of-range');
  observe(overflowExit,'out-of-range result');
  assert.equal(overflowExit.status,1,'out-of-range guest return must reject instead of truncating');
  assert.match(overflowExit.stderr,/0\.\.255|exit status.*range/i);
  for(const c of manifest.cases){
    assert.match(c.id,/^[a-z0-9-]+$/);
    assert.equal(c.path,c.id+'.atto');
    assert.equal(c.expected.value,'42','exit-status ABI only supports this fixed oracle');
    const source=join(root,'fixtures/design-pattern-guests-v1',c.path);
    assert.ok(lstatSync(source).isFile() && realpathSync(source)===resolve(source));
    const bytes=readFileSync(source);
    assert.equal(blob(bytes),c.blob,c.id+': wrong source blob');
    const local=join(scratch,c.path);
    writeFileSync(local,bytes,{flag:'wx'});
    const check=invoke(local,true,c.id+'-check');
    observe(check,c.id+' source check');
    if(check.status===1){
      assert.ok(check.stderr.trim().length>0,'missing rejection diagnostic');
      rows.push({id:c.id,source_blob:c.blob,status:'SOURCE_CHECK_REJECTED',diagnostic:check.stderr.trim()});
      continue;
    }
    checked(check,c.id+' source check');
    const p=invoke(local,false,c.id+'-execute');
    observe(p,c.id+' guest');
    const matched=p.status===42 && p.stdout===c.expected.stdout && p.stderr==='';
    rows.push({id:c.id,source_blob:c.blob,status:matched?'GUEST_MATCH':'GUEST_MISMATCH_OR_FAILED',actual_exit:p.status,stdout:p.stdout,stderr:p.stderr});
  }
  verify();
  assert.equal(fingerprint(),digest,'launcher/dependency fingerprint changed');
  assert.equal(rows.length,51);
  const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.java-launcher-receipt.v1',backend:'java-graalvm',mode,launcher_build_info:info,guest_native_aot:'NOT_PROVEN',result_channel:'bounded-exit-status-42',compiler_head:pin.head,compiler_tree:pin.tree,launcher_fingerprint_sha256:digest,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'SOURCE_REJECTED',exit_range_control:'REJECTED_298',positive_control:'GUEST_MATCH',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
