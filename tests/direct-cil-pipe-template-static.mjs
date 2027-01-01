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
const records=[["@|hello|","hello"],["@@EOF|α😀 | caféEOF|","α😀 | café"],["@@EOF|A EOF\\| BEOF|","A EOF| B"],["@|\\${not_code}|","${not_code}"],["@||",""],["@@Q|A\r\nB Q|","A\r\nB "],["@@${|${\\|${|","${|"],["@@{|\\${|","$"],["@@333|quotes \" and // not comment333|","quotes \" and // not comment"]];
const expected=Buffer.from(records.map(([,v])=>v+'\n').join('')+'local=40, again=40, add=42, sub=-1\nparam=-9223372036854775808\nmax=9223372036854775807\n','utf8');
try{
  ok('dotnet',['build',compiler,'-c','Release']);
  const compile=(...args)=>run('dotnet',['run','--project',compiler,'-c','Release','--no-build','--',...args]);
  fs.writeFileSync(src,'pub fnc render(int x):int { stdio.println(@@Q|param=${x}Q|); return 42; }\n'+
    'pub fnc main():int { int local = 40; int max = 9223372036854775807;\n'+
    records.map(([lit])=>'stdio.println('+lit+');').join('\n')+
    '\nstdio.println(@@Q|local=${local}, again=${ local }, add=${local+2}, sub=${local - 41}Q|); return second(render(-9223372036854775808),max); }\n'+
    'pub fnc second(int ignored,int x):int { stdio.print(@|max=${x}|); stdio.println(@||); return 42; }\n'+
    'pub fnc add_overflow(int x):int { stdio.print(@|must-not-publish=${x+1}|); return 42; }\n'+
    'pub fnc sub_overflow(int x):int { stdio.print(@|must-not-publish=${x-1}|); return 42; }');
  const compiled=compile(src,dll,'--allow-stdio');assert.equal(compiled.status,0,compiled.stderr.toString());
  const work=path.join(dir,'host');fs.mkdirSync(work);fs.copyFileSync(dll,path.join(work,'AttoGuest.dll'));
  const project=path.join(work,'Host.csproj');
  fs.writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
  fs.writeFileSync(path.join(work,'Program.cs'),'System.Console.OutputEncoding = new System.Text.UTF8Encoding(false, true); var c=(System.Globalization.CultureInfo)System.Globalization.CultureInfo.InvariantCulture.Clone(); c.NumberFormat.NegativeSign="~"; System.Globalization.CultureInfo.CurrentCulture=c; try { AttoGenerated.Functions.add_overflow(long.MaxValue); return 99; } catch (System.OverflowException) {} try { AttoGenerated.Functions.sub_overflow(long.MinValue); return 98; } catch (System.OverflowException) {} return checked((int)AttoGenerated.Functions.main());');
  const check=r=>{assert.equal(r.status,42);assert.deepEqual(r.stdout,expected);assert.equal(r.stderr.length,0);};
  const jit=path.join(dir,'jit'),aot=path.join(dir,'aot');
  ok('dotnet',['build',project,'-c','Release','-o',jit]);check(run('dotnet',[path.join(jit,'Host.dll')]));
  ok('dotnet',['publish',project,'-c','Release','-r','linux-x64','-p:PublishAot=true','-o',aot]);
  const isolated=path.join(dir,'isolated');fs.mkdirSync(isolated);const exe=path.join(isolated,'Host');fs.copyFileSync(path.join(aot,'Host'),exe);fs.chmodSync(exe,0o755);
  assert.equal(fs.readFileSync(exe).subarray(0,4).toString('hex'),'7f454c46');check(run(exe,[]));
  const bad=[["stdio.print(@|${1}|);","E_PIPE_TEMPLATE_INTERPOLATION_UNSUPPORTED"],["stdio.print(@@bad tag|x|);","E_PIPE_TEMPLATE_TAG_CHAR"],["stdio.print(@@|x|);","E_PIPE_TEMPLATE_OPENER"],["stdio.print(@@EOF|x eof|);","E_PIPE_TEMPLATE_UNTERMINATED"],["stdio.print(@|\u202e|);","E_SOURCE"],["stdio.print(@|ééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééé|);","E_LIMIT"],["stdio.print(@@xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx|payload|);","E_PIPE_TEMPLATE_FENCE_LIMIT"]].map(([body,diag])=>[source(body),diag]);
  for(const [badSource,diagnostic] of bad){
    fs.writeFileSync(src,badSource);fs.rmSync(dll,{force:true});
    const r=compile(src,dll,'--allow-stdio');assert.equal(r.status,2,r.stderr.toString());assert.ok(r.stderr.toString().includes(diagnostic),r.stderr.toString());assert.ok(!fs.existsSync(dll));assert.ok(!fs.existsSync(dll+'.tmp'));
  }
  for(const body of ['stdio.print(@|${unknown}|);','stdio.print(@|${x*1}|);','stdio.print(@|${x+01}|);','stdio.print(@|${x+9223372036854775808}|);','stdio.print(@|${x- -1}|);','stdio.print(@|${x+1+2}|);','stdio.print(@|${x}|, "other");','stdio.print(@|'+ 'a'.repeat(237)+'${x}|);','stdio.print(@|'+ '${x}'.repeat(9)+'|);']){
    fs.writeFileSync(src,source('int x=1; '+body));fs.rmSync(dll,{force:true});
    const r=compile(src,dll,'--allow-stdio');assert.equal(r.status,2,r.stderr.toString());assert.ok(!fs.existsSync(dll));assert.ok(!fs.existsSync(dll+'.tmp'));
  }
  fs.writeFileSync(src,source('int x=1; stdio.print(@|${x}|);'));
  const denied=compile(src,dll);assert.equal(denied.status,2);assert.ok(denied.stderr.toString().includes('E_PERMISSION'));assert.ok(!fs.existsSync(dll));
  console.log('NET_PIPE_TEMPLATE_STATIC_PASS records=9 dynamic_records=3 coreclr=1 nativeaot=1 negative=16 overflow_no_publish=2 permission_denials=1');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
