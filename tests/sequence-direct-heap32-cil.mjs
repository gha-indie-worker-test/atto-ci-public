import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,copyFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [compilerArg,fixtureArg,repoArg]=process.argv.slice(2);
assert.ok(compilerArg&&fixtureArg&&repoArg);
const compiler=resolve(compilerArg),root=resolve(fixtureArg),repo=resolve(repoArg);
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));assert.equal(manifest.cases.length,12);
const dir=mkdtempSync(join(tmpdir(),'atto-net-heap32-'));
const run=(cmd,args,timeout=60000)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
const ok=(cmd,args,timeout)=>{const r=run(cmd,args,timeout);assert.equal(r.status,0,r.stdout+r.stderr);return r;};
const sha=b=>createHash('sha256').update(b).digest('hex');
const inputs=[...Array.from({length:41},(_,i)=>BigInt(i-20)),-9223372036854775808n,-4294967296n,-2147483649n,-256n,255n,256n,2147483648n,4294967296n,9223372036854775807n];
function expected(id,i){
 if(id==='array-write-frame'&&i>=0n&&i<3n){const a=[11,22,33];a[Number(i)]=42;return {status:0,stdout:[a[0],42,a[2]].join('\n')+'\n'};}
 if(id==='tuple-dynamic-read'&&i>=0n&&i<2n)return {status:0,stdout:[11,42][Number(i)]+'\n'};
 return {status:10,stdout:''};
}
function result(exe,args,want){const r=run(exe,args);assert.equal(r.stderr,'');assert.deepEqual({status:r.status,stdout:r.stdout},want);}
let closed=0,external=0,exhaustion=0,admission=0;
try{
 const adapter=join(dir,'adapter');mkdirSync(adapter);
 copyFileSync(join(repo,'runtime/Ores.Net.Runtime/ActorSlabHeap.cs'),join(adapter,'ActorSlabHeap.cs'));
 copyFileSync(join(repo,'tests/SequenceHeap32Storage.cs'),join(adapter,'Storage.cs'));
 const project=join(adapter,'AttoSequenceHeap32Host.csproj');
 writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><AllowUnsafeBlocks>true</AllowUnsafeBlocks><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><TreatWarningsAsErrors>true</TreatWarningsAsErrors><IsAotCompatible>true</IsAotCompatible></PropertyGroup></Project>');
 ok('dotnet',['build',project,'-c','Release','-o',join(adapter,'out')],300000);
 const hostDll=join(adapter,'out','AttoSequenceHeap32Host.dll');
 for(const c of manifest.cases){
  assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
  const file=join(root,c.path),bytes=readFileSync(file);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),c.blob);
  for(const [mode,command] of [['stack','--sequence-cil-v1'],['heap32','--sequence-heap32-cil-v1']]){
   const work=join(dir,c.id+'-'+mode);mkdirSync(work);const dll=join(work,'AttoGuest.dll');
   const denied=run('dotnet',[compiler,command,file,dll]);assert.equal(denied.status,2);assert.ok(!existsSync(dll));admission++;
   ok('dotnet',[compiler,command,file,dll,'--allow-stdio']);
   copyFileSync(hostDll,join(work,'AttoSequenceHeap32Host.dll'));
   const proj=join(work,'Host.csproj');
   writeFileSync(proj,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><InvariantGlobalization>true</InvariantGlobalization><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference><Reference Include="AttoSequenceHeap32Host"><HintPath>AttoSequenceHeap32Host.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
   writeFileSync(join(work,'Program.cs'),'using System.Globalization; using AttoSequenceHeap32Host; bool exhausted=args.Length==2&&args[1]=="exhausted"; if(args.Length>2||(args.Length==2&&!exhausted))return 99; long i=0; if(args.Length>0&&!long.TryParse(args[0],NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out i))return 99; Storage.Initialize(exhausted); int status=args.Length==0?AttoGenerated.Functions.SequenceClosedMain():AttoGenerated.Functions.SequenceRun(i); Storage.Finish(status,'+(mode==='heap32'?'true':'false')+',exhausted); return status;');
   ok('dotnet',['publish',proj,'-c','Release','-r','linux-x64','-o',join(work,'out')],300000);
   const isolated=join(work,'isolated');mkdirSync(isolated);const exe=join(isolated,'Host');copyFileSync(join(work,'out','Host'),exe);
   const elf=readFileSync(exe);assert.equal(elf.subarray(0,4).toString('hex'),'7f454c46');
   result(exe,[],c.expected.kind==='stdout'?{status:0,stdout:c.expected.value}:{status:10,stdout:c.expected.stdoutBeforeFailure});closed++;
   if(c.expected.kind==='stdout')for(const i of inputs){result(exe,[String(i)],expected(c.id,i));external++;}
   if(mode==='heap32'){result(exe,['0','exhausted'],{status:12,stdout:''});exhaustion++;}
   console.log(JSON.stringify({id:c.id,mode,cil_sha256:sha(readFileSync(dll)),elf_sha256:sha(elf)}));
  }
 }
 assert.deepEqual([closed,external,exhaustion,admission],[24,200,12,24]);
 console.log('NET_DIRECT_HEAP32_CIL_PASS closed=24 external=200 exhaustion=12 admission=24');
}finally{rmSync(dir,{recursive:true,force:true});}
