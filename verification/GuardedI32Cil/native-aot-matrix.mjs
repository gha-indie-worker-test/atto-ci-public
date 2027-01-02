import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const [source,compiler,work]=process.argv.slice(2,5).map(x=>resolve(x));
const shard=Number(process.argv[5]);
assert.ok(Number.isInteger(shard)&&shard>=0&&shard<3,'shard 0..2 required');
const raw=readFileSync(join(source,'verification/GuardedI32Cil/checked-i32-guard-boundary-matrix-v1.json'));
assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'55976da3e81412321747a07e8318585d3fa3c340');
const m=JSON.parse(raw);
assert.equal(m.cases.length,12);assert.equal(m.vectors.length,15);
const run=(exe,args,timeout=120000)=>{const r=spawnSync(exe,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
const good=(r,id)=>{if(r.status!==0)console.error(id,r.stdout,r.stderr);assert.equal(r.status,0,id);return r.stdout;};
mkdirSync(work);
let values=0,traps=0,denials=0,native=0;
function emit(c,mode,d){mkdirSync(d);const s=join(d,'guest.atto'),a=join(d,'AttoI32Guest.dll');writeFileSync(s,c.source);const r=run('dotnet',[compiler,mode?'--static-checked-i32-cil-v1':'--checked-i32-cil-v1',s,a]);return {a,r};}
function execute(c,mode){
 const d=join(work,c.id+'-'+(mode?'static':'runtime'));
 const {a,r}=emit(c,mode,d);good(r,c.id);assert.ok(existsSync(a));
 const project=join(d,'Observer.csproj');
 writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><PublishAot>true</PublishAot><InvariantGlobalization>true</InvariantGlobalization><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup><ItemGroup><Reference Include="AttoI32Guest"><HintPath>AttoI32Guest.dll</HintPath></Reference></ItemGroup></Project>');
 writeFileSync(join(d,'Program.cs'), 'using System; using System.Globalization; class Observer { static int Main(string[] args) { foreach(string arg in args) { int x=int.Parse(arg,CultureInfo.InvariantCulture); try { Console.WriteLine(AttoGenerated.Functions.main(x).ToString(CultureInfo.InvariantCulture)); } catch (OverflowException) { Console.WriteLine("OVERFLOW"); } } return 0; } }');
 const out=join(d,'out');good(run('dotnet',['publish',project,'-c','Release','-r','linux-x64','--self-contained','true','-o',out],240000),c.id+' NativeAOT');
 const exe=join(out,'Observer');const bytes=readFileSync(exe);assert.equal(bytes.subarray(0,4).toString('hex'),'7f454c46');assert.equal(bytes[4],2);assert.equal(bytes.readUInt16LE(18),62);
 const deps=good(run('ldd',[exe]),'ldd');assert.doesNotMatch(deps,/libcoreclr|libhostfxr|libhostpolicy/);
 // Execute only the native executable; no managed guest file or dotnet invocation at runtime.
 const standalone=join(work,c.id+'-'+(mode?'s':'r')+'-native');copyFileSync(exe,standalone);
 const result=run(standalone,m.vectors.map(String));
 assert.equal(result.stderr,'');
 const expected=c.expected.map(x=>x==='CHECKED_OVERFLOW'?'OVERFLOW':String(x));
 assert.deepEqual(good(result,c.id).trim().split(/\r?\n/),expected);
 native++;
 for(const x of expected){if(x==='OVERFLOW'){assert.equal(mode,false);traps++;}else values++;}
 console.log('NATIVE_AOT_GUEST',c.id,mode?'static':'runtime',createHash('sha256').update(bytes).digest('hex'));
}
try {
 for(const c of m.cases.slice(shard*4,shard*4+4)){
   assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.expected.length,15);
   execute(c,false);
   if(c.staticAdmission==='ADMIT')execute(c,true);
   else{
     assert.equal(c.staticAdmission,'E_CHECKED_I32_UNPROVEN');
     const {a,r}=emit(c,true,join(work,c.id+'-denied'));
     assert.equal(r.status,2,c.id);assert.ok(!existsSync(a));assert.match(r.stderr,/E_CHECKED_I32_UNPROVEN/);denials++;
   }
 }
 const totals=[[103,2,1,7],[120,0,0,8],[104,1,1,7]];
 assert.deepEqual([values,traps,denials,native],totals[shard]);
 console.log('NET_I32_NATIVE_AOT_MATRIX_PASS shard='+shard+' values='+values+' traps='+traps+' static_denials='+denials+' native_executables='+native);
}finally{rmSync(work,{recursive:true,force:true});}
