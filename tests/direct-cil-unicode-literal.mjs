import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const compiler=path.join(root,'compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atto-net-utf16-'));
const src=path.join(dir,'guest.atto'), dll=path.join(dir,'AttoGuest.dll');
const run=(cmd,args,timeout=300000)=>{
  const r=spawnSync(cmd,args,{timeout,maxBuffer:16<<20});assert.ifError(r.error);assert.equal(r.signal,null);return r;
};
const ok=(cmd,args)=>{const r=run(cmd,args);assert.equal(r.status,0,r.stdout.toString()+r.stderr.toString());return r;};
const source=body=>'pub fnc main(): int {\n'+body+'\nreturn 42;\n}\n';
const cp=String.fromCodePoint;
const values=[cp(0x10000),cp(0x1F600),cp(0x1D11E),cp(0x20000),cp(0x10437),cp(0x1F680),
  'a"'+cp(0x1F600),'\\'+cp(0x1F600),'//'+cp(0x1F600),cp(0x1F600)+'//',cp(0x1F600)+cp(0x1F680),'é'+cp(0x1F600)];
const escaped=s=>JSON.stringify(s).replace(/[\uD800-\uDFFF]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
let expected=Buffer.from(values.map(v=>v+'\n'+v+'\n').join(''),'utf8');
try{
  ok('dotnet',['build',compiler,'-c','Release']);
  const compile=(...args)=>run('dotnet',['run','--project',compiler,'-c','Release','--no-build','--',...args]);
  fs.writeFileSync(src,source(values.map(v=>'stdio.println('+JSON.stringify(v)+');\nstdio.println('+escaped(v)+');').join('\n')));
  assert.equal(compile(src,dll,'--allow-stdio').status,0);
  const work=path.join(dir,'host');fs.mkdirSync(work);fs.copyFileSync(dll,path.join(work,'AttoGuest.dll'));
  const project=path.join(work,'Host.csproj');
  fs.writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
  fs.writeFileSync(path.join(work,'Program.cs'),'System.Console.OutputEncoding = new System.Text.UTF8Encoding(false, true); return checked((int)AttoGenerated.Functions.main());');
  const check=r=>{assert.equal(r.status,42);assert.deepEqual(r.stdout,expected);assert.equal(r.stderr.length,0);};
  const jit=path.join(dir,'jit'),aot=path.join(dir,'aot');
  ok('dotnet',['build',project,'-c','Release','-o',jit]);check(run('dotnet',[path.join(jit,'Host.dll')]));
  ok('dotnet',['publish',project,'-c','Release','-r','linux-x64','-p:PublishAot=true','-o',aot]);
  const isolated=path.join(dir,'isolated');fs.mkdirSync(isolated);const exe=path.join(isolated,'Host');fs.copyFileSync(path.join(aot,'Host'),exe);fs.chmodSync(exe,0o755);
  assert.equal(fs.readFileSync(exe).subarray(0,4).toString('hex'),'7f454c46');check(run(exe,[]));
  const bad=[
    [source(cp(0x1f600)+';'),'E_SOURCE'],
    [source('// '+cp(0x1f600)+'\n'),'E_SOURCE'],
    [source('// " '+cp(0x1f600)+'\n'),'E_SOURCE'],
    [source('stdio.print("'+cp(0xe0001)+'");'),'E_SOURCE'],
    [source('stdio.print("'+cp(0xe0020)+'");'),'E_SOURCE'],
    [source('stdio.print("'+cp(0x202e)+'");'),'E_SOURCE'],
    [source('stdio.print("'+cp(0x2028)+'");'),'E_SOURCE'],
    [source('stdio.print("\\'+cp(0x1f600)+'");'),'E_SOURCE'],
    [source('stdio.print("\\ud800");'),'E_STDIO_LITERAL'],
    [source('stdio.print("\\udc00");'),'E_STDIO_LITERAL']
  ];
  for(const [badSource,diagnostic] of bad){
    fs.writeFileSync(src,badSource);fs.rmSync(dll,{force:true});
    const r=compile(src,dll,'--allow-stdio');assert.equal(r.status,2,r.stderr.toString());assert.ok(r.stderr.toString().includes(diagnostic),r.stderr.toString());assert.ok(!fs.existsSync(dll));assert.ok(!fs.existsSync(dll+'.tmp'));
  }
  fs.writeFileSync(src,source('stdio.print("'+cp(0x1f600)+'");'));
  const denied=compile(src,dll);assert.equal(denied.status,2);assert.ok(denied.stderr.toString().includes('E_PERMISSION'));assert.ok(!fs.existsSync(dll));
  // Invalid UTF-8 that would encode a lone UTF-16 surrogate is rejected at file decode.
  fs.writeFileSync(src,Buffer.concat([Buffer.from('pub fnc main(): int { stdio.print("'),Buffer.from([0xed,0xa0,0x80]),Buffer.from('"); return 42; }')]));
  const malformed=compile(src,dll,'--allow-stdio');assert.equal(malformed.status,3);assert.ok(!fs.existsSync(dll));
  console.log('NET_UNICODE_LITERAL_PASS pairs=12 records=24 coreclr=1 nativeaot=1 profile_rejects=10 permission_denials=1 malformed_utf8=1');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
