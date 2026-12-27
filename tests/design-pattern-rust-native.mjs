// Rust native/oresc checked-i64 objects, linked via a full-width scalar entry.
// Bounded scalar AOT evidence, not full executable-linking or actor support.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'e8a44e0d961191c5284bcb58d4962b573fe633dd',tree:'0bc5f9a1a1917797e1e6579ba7edad2d774e8ad2'};
assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');
assert.ok(process.env.ATTO_COMPILER_REPO);
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const cmd=(program,args,cwd,timeout=30000)=>spawnSync(program,args,{cwd,timeout,maxBuffer:16<<20});
const str=b=>b.toString('utf8');
function observed(p,label){assert.equal(p.error,undefined,label);assert.equal(p.signal,null,label);assert.ok(Number.isInteger(p.status),label);}
function checked(p,label){observed(p,label);assert.equal(p.status,0,label+': '+str(p.stderr));return p.stdout;}
const git=(dir,...args)=>str(checked(cmd('git',['-C',dir,...args],dir),'git')).trim();
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function verify(){assert.equal(git(repo,'rev-parse','HEAD'),pin.head);assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'');assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'');}
verify();assert.equal(manifest.cases.length,51);assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
const scratch=mkdtempSync(join(tmpdir(),'atto-rust-native-patterns-'));
const rows=[];
try{
  const target=join(scratch,'target');
  checked(cmd('cargo',['build','--locked','--release','--manifest-path',join(repo,'native/Cargo.toml'),'--bin','oresc','--target-dir',target],repo,1800000),'fresh Rust native build');
  const compiler=join(target,'release','oresc'),driver=join(root,'tests/design-pattern-rust-native-entry.c');
  const digest=hash(readFileSync(compiler)),driverDigest=hash(readFileSync(driver));
  const compile=(source,out)=>cmd(compiler,['--strict-aot','--checked-i64',source,out],scratch);
  function execute(id,source,expected){
    const obj=join(scratch,id+'.o'),again=join(scratch,id+'.repeat.o');
    const p=compile(source,obj);observed(p,id+' emit-object');
    if(p.status===1){assert.equal(p.stdout.length,0,'rejected source emitted stdout');assert.throws(()=>lstatSync(obj),{code:'ENOENT'});assert.ok(str(p.stderr).trim());return {status:'COMPILER_REJECTED',diagnostic:str(p.stderr).trim()};}
    checked(p,id+' emit-object');const bytes=readFileSync(obj);
    assert.equal(bytes.subarray(0,4).toString('hex'),'7f454c46','expected ELF object');
    assert.equal(bytes.readUInt16LE(16),1,'expected relocatable ELF');
    checked(compile(source,again),id+' repeat');assert.deepEqual(readFileSync(again),bytes,'nondeterministic object');
    const exe=join(scratch,id+'.bin'),result=join(scratch,id+'.result');
    try{
      checked(cmd('objcopy',['--redefine-sym','main=atto_pattern_guest_main',obj],scratch),id+' rename entry');
      checked(cmd('cc',['-std=c11','-Wall','-Wextra','-Werror',driver,obj,'-o',exe],scratch),id+' native link');
      const exeBytes=readFileSync(exe);assert.equal(exeBytes.subarray(0,4).toString('hex'),'7f454c46');
      const out=cmd(exe,[result],scratch,10000);checked(out,id+' guest');assert.equal(str(out.stderr),'');
      const raw=readFileSync(result,'utf8');assert.match(raw,/^-?(0|[1-9][0-9]*)\n$/);
      const actual={value:raw.trim(),stdout:str(out.stdout)};
      return {status:JSON.stringify(actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH',actual,expected,object_sha256:hash(bytes),native_sha256:hash(exeBytes)};
    }catch(e){return {status:'NATIVE_LINK_OR_GUEST_FAILED',object_sha256:hash(bytes),diagnostic:String(e.message)};}
  }
  const bad=join(scratch,'bad.atto');writeFileSync(bad,'pub fnc main(): int { return missing_pattern_symbol; }');
  const badOut=join(scratch,'bad.o');const neg=compile(bad,badOut);assert.throws(()=>lstatSync(badOut),{code:'ENOENT'});observed(neg,'negative');assert.equal(neg.status,1);assert.equal(neg.stdout.length,0);assert.match(str(neg.stderr),/unknown|unbound|undefined/i);
  const good=join(scratch,'good.atto');writeFileSync(good,'pub fnc main(): int { return 42; }');
  assert.equal(execute('positive',good,{value:'42',stdout:''}).status,'GUEST_MATCH');
  for(const c of manifest.cases){assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');const source=join(root,'fixtures/design-pattern-guests-v1',c.path);assert.ok(lstatSync(source).isFile()&&realpathSync(source)===resolve(source));const bytes=readFileSync(source);assert.equal(blob(bytes),c.blob);const local=join(scratch,c.path);writeFileSync(local,bytes,{flag:'wx'});rows.push({id:c.id,source_blob:c.blob,...execute(c.id,local,{value:c.expected.value,stdout:c.expected.stdout})});}
  verify();assert.equal(hash(readFileSync(compiler)),digest);assert.equal(hash(readFileSync(driver)),driverDigest);assert.equal(rows.length,51);
  const matched=rows.filter(c=>c.status==='GUEST_MATCH').length;
  console.log(JSON.stringify({schema:'atto.patterns.rust-native-object-receipt.v1',backend:'rs-native',target:'linux-x86_64-scalar-object',compiler_head:pin.head,compiler_tree:pin.tree,compiler_sha256:digest,driver_sha256:driverDigest,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),rustc:str(checked(cmd('rustc',['--version'],repo),'rustc')).trim(),positive_control:'GUEST_MATCH',negative_control:'REJECTED_NO_OBJECT',matched,rows},null,2));
  if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
