// Direct CIL guest -> CoreCLR or NativeAOT, no interpreter fallback.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdirSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const candidate=process.argv[2]==='nativeaot-const';
const pin=candidate?{head:'198187e3400f94d0b3b6c8286157501b04d0623a',tree:'6073b199498f4fcb2857f95187d6f2c72c069c09'}:{head:'0b905491b1854560274d14d94124eb0466b9ba39',tree:'678c2e0c0f9740c708a34ef0536bfb66041db2e6'};
assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');
const mode=process.argv[2];
assert.ok(['coreclr','nativeaot','nativeaot-const'].includes(mode));
const native=mode==='nativeaot'||candidate;
assert.ok(process.env.ATTO_COMPILER_REPO);
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const command=(program,args,cwd,timeout=90000)=>spawnSync(program,args,{cwd,encoding:'utf8',timeout,maxBuffer:4<<20});
function observed(p,label){assert.equal(p.error,undefined,label+': process error');assert.equal(p.signal,null,label+': signal');assert.ok(Number.isInteger(p.status));}
function checked(p,label){observed(p,label);assert.equal(p.status,0,label+': '+p.stderr);return p.stdout;}
const git=(dir,...args)=>checked(command('git',['-C',dir,...args],dir,10000),'git').trim();
function verify(){assert.equal(git(repo,'rev-parse','HEAD'),pin.head);assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'');assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'');}
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
assert.equal(manifest.cases.length,51);assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
verify();
const scratch=mkdtempSync(join(tmpdir(),'atto-net-patterns-'));
const rows=[];
try{
 const project=join(repo,'compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj');
 const compilerDir=join(scratch,'compiler');
 checked(command('dotnet',['build',project,'-c','Release','-o',compilerDir],repo,600000),'fresh direct CIL compiler');
 const compiler=join(compilerDir,'Atto.Cil.Compiler.dll');
 assert.ok(lstatSync(compiler).isFile());
 const digest=hash(readFileSync(compiler));
 const driver=join(root,'tests/design-pattern-net-entry.cs'),proj=join(root,'tests/design-pattern-net-entry.csproj');
 const driverDigest=hash(readFileSync(driver)),projectDigest=hash(readFileSync(proj));
 const compile=(source,output,allow)=>command('dotnet',[compiler,source,output,...(allow?['--allow-stdio']:[])],repo);
 function execute(id,source,stdout){
   const dir=join(scratch,id);mkdirSync(dir);
   const guest=join(dir,'AttoGuest.dll'), repeat=join(dir,'Repeat.dll');
   const p=compile(source,guest,stdout!=='');observed(p,id+' compile');
   if(p.status===2){assert.equal(existsSync(guest),false,id+': rejected source emitted CIL');assert.match(p.stderr,/E_[A-Z0-9_]+:/);return {status:'COMPILER_REJECTED',diagnostic:p.stderr.trim()};}
   checked(p,id+' compile');assert.ok(lstatSync(guest).isFile());
   const bytes=readFileSync(guest);
   assert.equal(bytes.subarray(0,2).toString(),'MZ','missing PE header');
   checked(compile(source,repeat,stdout!==''),id+' repeat compile');
   assert.deepEqual(readFileSync(repeat),bytes,'nondeterministic CIL');
   copyFileSync(driver,join(dir,'Program.cs'));copyFileSync(proj,join(dir,'Host.csproj'));
   const out=join(dir,'output'),result=join(dir,'return.txt');
   try{
     if(native)checked(command('dotnet',['publish','Host.csproj','-c','Release','-r','linux-x64','-p:PublishAot=true','--self-contained','true','-o',out],dir,600000),id+' native publish');
     else checked(command('dotnet',['build','Host.csproj','-c','Release','-o',out],dir,300000),id+' managed build');
     const artifact=join(out,native?'AttoPatternGuest':'AttoPatternGuest.dll');
     assert.ok(lstatSync(artifact).isFile());
     const artifactBytes=readFileSync(artifact);
     if(native)assert.equal(artifactBytes.subarray(0,4).toString('hex'),'7f454c46','not ELF native executable');
     else assert.deepEqual(readFileSync(join(out,'AttoGuest.dll')),bytes,'linked managed guest differs');
     const actual=native?command(artifact,[result],dir,15000):command('dotnet',[artifact,result],dir,15000);
     checked(actual,id+' guest');assert.equal(actual.stderr,'');
     assert.ok(lstatSync(result).isFile());
     const raw=readFileSync(result,'utf8');assert.match(raw,/^-?(0|[1-9][0-9]*)\n$/);
     const value=raw.trim();
     return {status:value==='42'&&actual.stdout===stdout?'GUEST_MATCH':'GUEST_MISMATCH',actual:{value,stdout:actual.stdout},cil_sha256:hash(bytes),artifact_sha256:hash(artifactBytes)};
   }catch(e){return {status:'NATIVE_OR_MANAGED_BUILD_OR_GUEST_FAILED',cil_sha256:hash(bytes),diagnostic:String(e.message)};}
 }
 const bad=join(scratch,'negative.atto'),badOut=join(scratch,'negative.dll');
 writeFileSync(bad,'pub fnc main(): int { return missing_pattern_symbol; }');
 const neg=compile(bad,badOut,false);observed(neg,'negative control');assert.equal(neg.status,2);assert.match(neg.stderr,/E_SYMBOL:/);assert.equal(existsSync(badOut),false);
 const good=join(scratch,'positive.atto');writeFileSync(good,'pub fnc main(): int { return 42; }');
 assert.equal(execute('positive-control',good,'').status,'GUEST_MATCH');
 const denied=join(scratch,'stdio-denied.atto'),deniedOut=join(scratch,'stdio-denied.dll');
 writeFileSync(denied,'pub fnc main(): int { stdio.println(42); return 42; }');
 const noGrant=compile(denied,deniedOut,false);observed(noGrant,'stdout denial');assert.equal(noGrant.status,2);assert.match(noGrant.stderr,/E_PERMISSION:/);assert.equal(existsSync(deniedOut),false);
 for(const c of manifest.cases){
   assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');assert.equal(c.expected.value,'42');
   const source=join(root,'fixtures/design-pattern-guests-v1',c.path);
   assert.ok(lstatSync(source).isFile()&&realpathSync(source)===resolve(source));
   const bytes=readFileSync(source);assert.equal(blob(bytes),c.blob);
   const local=join(scratch,c.path);writeFileSync(local,bytes,{flag:'wx'});
   rows.push({id:c.id,source_blob:c.blob,...execute(c.id,local,c.expected.stdout)});
 }
 verify();assert.equal(hash(readFileSync(compiler)),digest);assert.equal(hash(readFileSync(driver)),driverDigest);assert.equal(hash(readFileSync(proj)),projectDigest);
 assert.equal(rows.length,51);const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
 console.log(JSON.stringify({schema:'atto.patterns.net-direct-cil-receipt.v1',backend:'net',mode,compiler_head:pin.head,compiler_tree:pin.tree,compiler_sha256:digest,driver_sha256:driverDigest,project_sha256:projectDigest,fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'REJECTED_NO_CIL',stdout_control:'DENIED_NO_CIL',matched,rows},null,2));
 if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
