// Compile actual CIL guest assemblies and statically reference them from
// isolated NativeAOT executables. Success-path managed allocation only;
// checked overflow may allocate a host exception and is not zero-GC evidence.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [arg,head,tree,shardArg]=process.argv.slice(2);
assert(arg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree)&&/^[012]$/.test(shardArg),
 'usage: node scripts/run-leading-lambda-v2-net-nativeaot.mjs <checkout> <head> <tree> <shard 0..2>');
const shard=Number(shardArg), checkout=resolve(arg), root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json')), manifest=JSON.parse(bytes);
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
const hash=b=>createHash('sha256').update(b).digest('hex');
function run(exe,args,timeout=30000,cwd=checkout){
 const r=spawnSync(exe,args,{cwd,encoding:'utf8',timeout,maxBuffer:16*1024*1024});
 assert.ifError(r.error);assert.equal(r.signal,null);return r;
}
function ok(exe,args,timeout,cwd){
 const r=run(exe,args,timeout,cwd);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;
}
function identity(){
 const git=(...args)=>ok('git',args).trim();
 assert.equal(git('rev-parse','HEAD'),head);
 assert.equal(git('write-tree'),tree);
 assert.equal(git('status','--porcelain'),'');
}
identity();
const scratch=mkdtempSync(join(tmpdir(),'atto-v2-nativeaot-'));
try{
 const build=join(scratch,'compiler');
 ok('dotnet',['build',join(checkout,'compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj'),'-c','Release','-o',build],300000);
 const compiler=join(build,'Atto.Cil.Compiler.dll'),compilerSha256=hash(readFileSync(compiler));
 const rows=[];
 const pairs=manifest.pairs.filter((_,i)=>i%3===shard);
 for(const pair of pairs)for(const fixture of pair.fixtures){
  assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
  const dir=join(scratch,fixture.id);mkdirSync(dir);
  const src=join(dir,'source.atto'),dll=join(dir,'AttoGuest.dll');
  writeFileSync(src,fixture.source);
  const compiled=run('dotnet',[compiler,src,dll]);
  let observed,allocation;
  if(compiled.status===2){
   assert(!existsSync(dll));assert.equal(compiled.stdout,'');assert.match(compiled.stderr,/^E_[A-Z0-9_]+:/);
   observed={compile:'reject',diagnostic:compiled.stderr.trim(),guest_artifact:false};
  }else{
   assert.equal(compiled.status,0,compiled.stderr);
   const artifactSha256=hash(readFileSync(dll));
   writeFileSync(join(dir,'Host.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><TreatWarningsAsErrors>true</TreatWarningsAsErrors><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
   writeFileSync(join(dir,'Program.cs'),[
    'using System;',
    'using System.Globalization;',
    'using System.Runtime.CompilerServices;',
    'static class Host {',
    '  [MethodImpl(MethodImplOptions.NoInlining)] static byte[] AllocateControl() => new byte[128];',
    '  public static int Main(string[] args) {',
    '    if(args.Length==1 && args[0]=="control"){',
    '      long before=GC.GetAllocatedBytesForCurrentThread();',
    '      var allocated=AllocateControl();',
    '      long delta=GC.GetAllocatedBytesForCurrentThread()-before;',
    '      GC.KeepAlive(allocated);',
    '      if(delta<=0)return 92;',
    '      Console.WriteLine("CONTROL "+delta.ToString(CultureInfo.InvariantCulture));return 0;',
    '    }',
    '    try {',
    '      long before=GC.GetAllocatedBytesForCurrentThread();',
    '      long result=AttoGenerated.Functions.main();',
    '      long delta=GC.GetAllocatedBytesForCurrentThread()-before;',
    '      Console.WriteLine("RETURN "+result.ToString(CultureInfo.InvariantCulture)+" "+delta.ToString(CultureInfo.InvariantCulture));',
    '      return 0;',
    '    } catch(OverflowException) {',
    '      Console.Error.WriteLine("ATTO_CHECKED_I64_OVERFLOW");return 70;',
    '    }',
    '  }',
    '}'
   ].join('\n'));
   const out=join(dir,'out'),isolated=join(dir,'isolated');mkdirSync(isolated);
   ok('dotnet',['publish',join(dir,'Host.csproj'),'-c','Release','-r','linux-x64','-o',out],360000);
   assert.equal(hash(readFileSync(dll)),artifactSha256,'guest CIL changed');
   const exe=join(isolated,'Host');copyFileSync(join(out,'Host'),exe);
   assert.deepEqual(readdirSync(isolated),['Host']);
   assert.match(ok('readelf',['-h',exe]),/ELF64/);
   assert(!existsSync(join(out,'Host.dll'))&&!existsSync(join(out,'Host.runtimeconfig.json')));
   const control=ok(exe,['control'],10000,isolated).trim();
   assert.match(control,/^CONTROL [1-9][0-9]*$/);
   const guest=run(exe,[],10000,isolated);
   allocation={executableSha256:hash(readFileSync(exe)),positiveControlBytes:control.split(' ')[1],measurement:'current-thread managed allocated bytes around cold guest call; not native allocator tracing'};
   if(guest.status===70){
    assert.equal(guest.stdout,'');assert.equal(guest.stderr.trim(),'ATTO_CHECKED_I64_OVERFLOW');
    observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256};
    allocation.guestBytes='NOT_MEASURED_EXCEPTION_PATH';
   }else{
    assert.equal(guest.status,0,guest.stderr);assert.equal(guest.stderr,'');
    const match=/^RETURN (-?(?:0|[1-9][0-9]*)) (0|[1-9][0-9]*)$/.exec(guest.stdout.trim());
    assert(match,guest.stdout);
    const n=BigInt(match[1]);assert(n>=-(1n<<63n)&&n<=(1n<<63n)-1n);
    observed={compile:'accept',outcome:'return',value:match[1],artifactSha256};
    allocation.guestBytes=match[2];
   }
  }
  const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
  rows.push({id:fixture.id,sourceSha256:hash(fixture.source),expected:pair.expected,observed,matches,...(allocation?{allocation}:{})});
  console.log('NATIVEAOT_ROW '+JSON.stringify(rows.at(-1)));
 }
 identity();
 const zeroReturnRows=rows.filter(r=>r.observed.outcome==='return'&&r.allocation?.guestBytes==='0').length;
 const returnRows=rows.filter(r=>r.observed.outcome==='return').length;
 console.log(JSON.stringify({schema:'leading-lambda-v2-net-nativeaot-receipt',head,tree,compilerSha256,manifestSha256:hash(bytes),shard,rows,matches:rows.filter(r=>r.matches).length,zeroReturnRows,returnRows}));
 if(rows.some(r=>!r.matches)||zeroReturnRows!==returnRows)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
