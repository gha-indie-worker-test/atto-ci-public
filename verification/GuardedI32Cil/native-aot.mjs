import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const args=process.argv.slice(2);
assert.ok(args.length===3||(args.length===4&&args[3]==='--full'),'usage: native-aot.mjs SOURCE COMPILER WORK [--full]');
const full=args.length===4;
const [source,compiler,work]=args.slice(0,3).map(x=>resolve(x));
const raw=readFileSync(join(source,'verification/GuardedI32Cil/checked-i32-guarded-guest-v1.json'));
assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'feb5b7b3ddeb226af4a96005c87be33821390470');
const m=JSON.parse(raw);
const run=(exe,args,timeout=120000)=>{const r=spawnSync(exe,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
const good=(r,id)=>{if(r.status!==0)console.error(id,r.stdout,r.stderr);assert.equal(r.status,0,id);return r.stdout;};
mkdirSync(work);
let values=0,traps=0,denials=0,native=0;
function emit(c,mode,d){mkdirSync(d);const s=join(d,'guest.atto'),a=join(d,'AttoI32Guest.dll');writeFileSync(s,c.source);const r=run('dotnet',[compiler,mode?'--static-checked-i32-cil-v1':'--checked-i32-cil-v1',s,a]);return {a,r};}
function execute(c,mode,negative){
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
 const result=run(standalone,(negative?[c.overflowWitness]:m.vectors).map(String));
 assert.equal(result.stderr,'');assert.deepEqual(good(result,c.id).trim().split(/\r?\n/),negative?['OVERFLOW']:c.expected.map(String));
 native++;if(negative)traps++;else values+=m.vectors.length;
 console.log('NATIVE_AOT_GUEST',c.id,mode?'static':'runtime',createHash('sha256').update(bytes).digest('hex'));
}
try{
 for(const id of (full?m.positive.map(x=>x.id):['upper','rhs-and','rhs-or'])){const c=m.positive.find(x=>x.id===id);assert.ok(c);for(const mode of [false,true])execute(c,mode,false);}
 for(const id of (full?m.negative.map(x=>x.id):['unsafe-rhs-and','unsafe-rhs-or','min-negation'])){const c=m.negative.find(x=>x.id===id);assert.ok(c);execute(c,false,true);}
 for(const c of m.negative){const {a,r}=emit(c,true,join(work,c.id+'-denied'));assert.equal(r.status,2,c.id);assert.ok(!existsSync(a));assert.match(r.stderr,/E_CHECKED_I32_UNPROVEN/);denials++;}
 assert.deepEqual([values,traps,denials,native],full?[180,8,8,28]:[54,3,8,9]);
 console.log(full?'NET_I32_NATIVE_AOT_FULL_PASS values=180 traps=8 static_denials=8 native_executables=28':'NET_I32_NATIVE_AOT_SUBSET_PASS values=54 traps=3 static_denials=8 native_executables=9');
}finally{rmSync(work,{recursive:true,force:true});}
