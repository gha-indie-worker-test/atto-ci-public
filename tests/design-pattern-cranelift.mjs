// Separate native JIT and relocatable-object AOT routes. Never fall back.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'52279d14ba20508fdaa7b4cdc3d9c422c19a23f5',tree:'42d3aa7250b40427d06a5eeb30f25e3b76718ace'};
const mode=process.argv[2];assert.ok(['jit','object-aot'].includes(mode));
assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');
assert.ok(process.env.ATTO_COMPILER_REPO);
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const cmd=(program,args,cwd,timeout=30000)=>spawnSync(program,args,{cwd,timeout,maxBuffer:8<<20});
const str=b=>b.toString('utf8');
function observed(p,label){assert.equal(p.error,undefined,label);assert.equal(p.signal,null,label);assert.ok(Number.isInteger(p.status));}
function checked(p,label){observed(p,label);assert.equal(p.status,0,label+': '+str(p.stderr));return p.stdout;}
const git=(dir,...args)=>str(checked(cmd('git',['-C',dir,...args],dir),'git')).trim();
function verify(){assert.equal(git(repo,'rev-parse','HEAD'),pin.head);assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'');assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'');}
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
assert.equal(manifest.cases.length,51);assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
verify();
const scratch=mkdtempSync(join(tmpdir(),'atto-cranelift-pattern-'));const rows=[];
try{
 checked(cmd('cargo',['build','--locked','--release','--bin','orescranelift','--target-dir',join(scratch,'target')],repo,1200000),'build Cranelift');
 verify();
 const compiler=join(scratch,'target/release/orescranelift'),driver=join(root,'tests/design-pattern-cranelift-entry.c');
 const compilerDigest=hash(readFileSync(compiler)),driverDigest=hash(readFileSync(driver));
 const invoke=(action,source)=>cmd(compiler,[action,source],scratch,30000);
 function denial(p,label){observed(p,label);assert.equal(p.status,1);assert.equal(p.stdout.length,0,label+': rejected source emitted output');assert.match(str(p.stderr),/^orescranelift:/);}
 function execute(id,source,expected){
   const action=mode==='jit'?'ir':'emit-object';
   const p=invoke(action,source);observed(p,id);
   if(p.status===1){denial(p,id);return {status:'COMPILER_REJECTED',diagnostic:str(p.stderr).trim()};}
   const artifact=checked(p,id+' emit');assert.equal(p.stderr.length,0);assert.ok(artifact.length>0);
   assert.deepEqual(checked(invoke(action,source),id+' repeat emit'),artifact,'nondeterministic emission');
   if(mode==='jit'){
     if(expected.stdout!=='')return {status:'STDOUT_OBSERVER_UNSUPPORTED',ir_sha256:hash(artifact)};
     try{
       const g=invoke('run',source);checked(g,id+' native JIT');assert.equal(g.stderr.length,0);
       const value=str(g.stdout);assert.match(value,/^-?(0|[1-9][0-9]*)\n$/);
       const actual={value:value.trim(),stdout:''};
       return {status:JSON.stringify(actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH',actual,ir_sha256:hash(artifact),result_channel:'scalar-cli-result'};
     }catch(e){return {status:'GUEST_FAILED',diagnostic:String(e.message),ir_sha256:hash(artifact)};}
   }
   assert.equal(artifact.subarray(0,4).toString('hex'),'7f454c46','not ELF object');
   const object=join(scratch,id+'.o');writeFileSync(object,artifact,{flag:'wx'});
   try{
     const results=[];
     for(const opt of ['O0','O2']){
       const exe=join(scratch,id+'-'+opt),result=exe+'.return';
       checked(cmd('cc',['-'+opt,'-std=c11','-Wall','-Wextra','-Werror','-fsanitize=undefined','-fno-sanitize-recover=all',driver,object,'-o',exe],scratch,60000),id+' native link');
       const g=cmd(exe,[result],scratch,10000);checked(g,id+' guest');assert.equal(g.stderr.length,0);
       assert.ok(lstatSync(result).isFile());const value=readFileSync(result,'utf8');assert.match(value,/^-?(0|[1-9][0-9]*)\n$/);
       results.push({opt,actual:{value:value.trim(),stdout:str(g.stdout)},native_sha256:hash(readFileSync(exe))});
     }
     return {status:results.every(x=>JSON.stringify(x.actual)===JSON.stringify(expected))?'GUEST_MATCH':'GUEST_MISMATCH',results,object_sha256:hash(artifact)};
   }catch(e){return {status:'NATIVE_LINK_OR_GUEST_FAILED',diagnostic:String(e.message),object_sha256:hash(artifact)};}
 }
 const bad=join(scratch,'negative.atto');writeFileSync(bad,'pub fnc main(): int { return missing_pattern_symbol; }');
 const neg=invoke(mode==='jit'?'ir':'emit-object',bad);denial(neg,'negative');assert.match(str(neg.stderr),/unbound|unknown|unsupported identifier|undeclared/i);
 const good=join(scratch,'positive.atto');writeFileSync(good,'pub fnc main(): int { return 42; }');
 assert.equal(execute('positive-control',good,{value:'42',stdout:''}).status,'GUEST_MATCH');
 for(const c of manifest.cases){
   assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
   const source=join(root,'fixtures/design-pattern-guests-v1',c.path);assert.ok(lstatSync(source).isFile()&&realpathSync(source)===resolve(source));
   const bytes=readFileSync(source);assert.equal(blob(bytes),c.blob);
   const local=join(scratch,c.path);writeFileSync(local,bytes,{flag:'wx'});
   rows.push({id:c.id,source_blob:c.blob,...execute(c.id,local,{value:c.expected.value,stdout:c.expected.stdout})});
 }
 verify();assert.equal(hash(readFileSync(compiler)),compilerDigest);assert.equal(hash(readFileSync(driver)),driverDigest);
 assert.equal(rows.length,51);const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
 console.log(JSON.stringify({schema:'atto.patterns.cranelift-receipt.v1',backend:'cranelift',mode,compiler_head:pin.head,compiler_tree:pin.tree,compiler_sha256:compilerDigest,driver_sha256:driverDigest,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'REJECTED_NO_OUTPUT',positive_control:'GUEST_MATCH',matched,rows},null,2));
 if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
