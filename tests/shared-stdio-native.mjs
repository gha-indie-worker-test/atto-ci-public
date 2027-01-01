// Exact public corpus; direct CIL guest executed through CoreCLR and NativeAOT.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const corpus=process.argv[2];assert.ok(corpus);
const raw=fs.readFileSync(corpus),blob=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
assert.equal(blob,'5576bb41898bcad07854216ce9b06f91dc800c76');
const doc=JSON.parse(raw);assert.deepEqual([doc.positive.length,doc.negative.length],[41,3]);
const root=fileURLToPath(new URL('../',import.meta.url));
const compiler=path.join(root,'compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atto-net-stdio-'));
const src=path.join(dir,'guest.atto'), dll=path.join(dir,'AttoGuest.dll');
const invoke=(cmd,args,timeout=180000)=>{
  const r=spawnSync(cmd,args,{maxBuffer:16<<20,timeout});
  assert.ifError(r.error);assert.equal(r.signal,null);return r;
};
const ok=(cmd,args,timeout)=>{const r=invoke(cmd,args,timeout);assert.equal(r.status,0,r.stdout.toString()+r.stderr.toString());return r;};
let jit=0,aot=0,negative=0,failures=0;
try{
  ok('dotnet',['build',compiler,'-c','Release'],300000);
  const compile=(...args)=>invoke('dotnet',['run','--project',compiler,'-c','Release','--no-build','--',...args]);
  for(const v of doc.positive){
    const work=path.join(dir,v.id);fs.mkdirSync(work);
    try{
      fs.writeFileSync(src,v.source,'utf8');fs.rmSync(dll,{force:true});
      const emitted=compile(src,dll,'--allow-stdio');
      assert.equal(emitted.status,0,emitted.stdout.toString()+emitted.stderr.toString());
      fs.copyFileSync(dll,path.join(work,'AttoGuest.dll'));
      fs.writeFileSync(path.join(work,'Host.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
      fs.writeFileSync(path.join(work,'Program.cs'),'System.Console.OutputEncoding = new System.Text.UTF8Encoding(false, true);\nreturn checked((int)AttoGenerated.Functions.main());\n');
      const project=path.join(work,'Host.csproj'),j=path.join(work,'jit'),a=path.join(work,'aot');
      ok('dotnet',['build',project,'-c','Release','-o',j]);
      const check=(r)=>{assert.equal(r.status,v.exit_code);assert.equal(r.stdout.toString('hex'),v.stdout_utf8_hex);assert.equal(r.stderr.length,0);};
      check(invoke('dotnet',[path.join(j,'Host.dll')]));jit++;
      ok('dotnet',['publish',project,'-c','Release','-r','linux-x64','-p:PublishAot=true','-o',a],300000);
      const isolated=path.join(work,'isolated');fs.mkdirSync(isolated);
      fs.copyFileSync(path.join(a,'Host'),path.join(isolated,'Host'));fs.chmodSync(path.join(isolated,'Host'),0o755);
      check(invoke(path.join(isolated,'Host'),[]));aot++;
    }catch(e){failures++;console.error('CASE_FAILED',v.id,String(e));}
  }
  for(const v of doc.negative){
    try{
      fs.writeFileSync(src,v.source,'utf8');fs.rmSync(dll,{force:true});
      const r=compile(src,dll,'--allow-stdio');
      assert.equal(r.status,2,'normal CompilerError rejection required');assert.ok(r.stderr.length>0);assert.ok(!fs.existsSync(dll));assert.ok(!fs.existsSync(dll+'.tmp'));negative++;
    }catch(e){failures++;console.error('NEGATIVE_FAILED',v.id,String(e));}
  }
  // The supplementary scalar exception applies only inside quoted literals;
  // program tokens, comments and raw supplementary format scalars remain denied.
  let unicodeNegative=0;
  for(const source of [
    'pub fnc main(): int { 😀 return 7; }',
    'pub fnc main(): int { // 😀\n return 7; }',
    'pub fnc main(): int { stdio.print("'+String.fromCodePoint(0xE0001)+'"); return 7; }'
  ]){
    fs.writeFileSync(src,source,'utf8');fs.rmSync(dll,{force:true});
    const r=compile(src,dll,'--allow-stdio');
    assert.equal(r.status,2);assert.ok(r.stderr.toString().includes('E_SOURCE'));
    assert.ok(!fs.existsSync(dll));assert.ok(!fs.existsSync(dll+'.tmp'));unicodeNegative++;
  }
  assert.equal(unicodeNegative,3);
  console.log('NET_UNICODE_NEGATIVE_RECEIPT',unicodeNegative);
  console.log('NET_SHARED_STDIO_RECEIPT',JSON.stringify({blob,jit,aot,negative,failures,scope:'exact source, CoreCLR and isolated NativeAOT stdout bytes and exit; record boundaries unobserved'}));
  assert.deepEqual([jit,aot,negative,failures],[41,41,3,0]);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
