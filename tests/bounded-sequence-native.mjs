import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,copyFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [compilerArg,fixtureArg]=process.argv.slice(2), compiler=resolve(compilerArg),root=resolve(fixtureArg);
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));assert.equal(manifest.cases.length,12);
const dir=mkdtempSync(join(tmpdir(),'atto-net-sequence-'));
const run=(cmd,args,timeout=60000)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
const ok=(cmd,args,timeout)=>{const r=run(cmd,args,timeout);assert.equal(r.status,0,r.stdout+r.stderr);return r;};
const inputs=[...Array.from({length:41},(_,i)=>BigInt(i-20)),-9223372036854775808n,-4294967296n,-2147483649n,-256n,255n,256n,2147483648n,4294967296n,9223372036854775807n];
let pos=0,neg=0,accepted=0,rejected=0;
try{
 for(const c of manifest.cases){
  assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
  const file=join(root,c.path),bytes=readFileSync(file);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),c.blob);
  const work=join(dir,c.id);mkdirSync(work);const dll=join(work,'AttoGuest.dll');
  const denied=run('dotnet',[compiler,'--sequence-cil-v1',file,dll]);assert.equal(denied.status,2);assert.ok(!existsSync(dll));
  ok('dotnet',[compiler,'--sequence-cil-v1',file,dll,'--allow-stdio']);
  const project=join(work,'Host.csproj');
  writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><InvariantGlobalization>true</InvariantGlobalization><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
  writeFileSync(join(work,'Program.cs'),'using System.Globalization; return args.Length == 0 ? AttoGenerated.Functions.SequenceClosedMain() : args.Length == 1 && long.TryParse(args[0],NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long i) ? AttoGenerated.Functions.SequenceRun(i) : 99;');
  ok('dotnet',['publish',project,'-c','Release','-r','linux-x64','-o',join(work,'out')],300000);
  const isolated=join(work,'isolated');mkdirSync(isolated);const exe=join(isolated,'Host');copyFileSync(join(work,'out','Host'),exe);
  const elf=readFileSync(exe);assert.equal(elf.subarray(0,4).toString('hex'),'7f454c46');
  const g=run(exe,[]);assert.equal(g.stderr,'');
  if(c.expected.kind==='stdout'){assert.equal(g.status,0);assert.equal(g.stdout,c.expected.value);pos++;}
  else{assert.equal(g.status,10);assert.equal(g.stdout,c.expected.stdoutBeforeFailure);neg++;}
  console.log(JSON.stringify({id:c.id,cil_sha256:createHash('sha256').update(readFileSync(dll)).digest('hex'),elf_sha256:createHash('sha256').update(elf).digest('hex'),status:g.status}));
  if(c.expected.kind==='stdout')for(const i of inputs){
   const r=run(exe,[String(i)]);assert.equal(r.stderr,'');let expected=null;
   if(c.id==='array-write-frame'&&i>=0n&&i<3n){const a=[11,22,33];a[Number(i)]=42;expected=[a[0],42,a[2]].join('\n')+'\n';}
   if(c.id==='tuple-dynamic-read'&&i>=0n&&i<2n)expected=[11,42][Number(i)]+'\n';
   if(expected===null){assert.equal(r.status,10);assert.equal(r.stdout,'');rejected++;}
   else{assert.equal(r.status,0);assert.equal(r.stdout,expected);accepted++;}
  }
 }
 assert.deepEqual([pos,neg,accepted,rejected],[2,10,5,95]);
 console.log('NET_SEQUENCE_NATIVE_PASS closed=12 external=100 permission_denials=12 accepted=5 rejected=95');
}finally{rmSync(dir,{recursive:true,force:true});}
