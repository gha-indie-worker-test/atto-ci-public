// Real direct-CIL guests, statically linked in bounded NativeAOT batches.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,statSync,rmSync,mkdirSync,copyFileSync,readdirSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [corpus,compilerArg,shardArg,...extra]=process.argv.slice(2);
assert.ok(corpus&&compilerArg&&/^([0-9]|1[0-9]|2[0-3])$/.test(shardArg)&&!extra.length);
const compiler=resolve(compilerArg),shard=Number(shardArg);
const {nestedCases,sourceFor}=await import(pathToFileURL(resolve(corpus)));
const rows=nestedCases();assert.equal(rows.length,1452);
const all=rows.flatMap(r=>['direct-angle','direct-bullet'].map(form=>({r,form})));
const selected=all.filter((_,i)=>i%24===shard);assert.ok(selected.length===121);
const work=mkdtempSync(join(tmpdir(),'atto-cil-batch-'));
function run(cmd,args,timeout=600000,cwd=work){
 const p=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout,maxBuffer:32*1024*1024});
 assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr+'\n'+p.stdout);return p;
}
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
try{
 const source=join(work,'guest.atto');writeFileSync(source,sourceFor(selected[0].r,selected[0].form));
 for(const bad of ['','../bad','9Bad','a.b','x-y','A'.repeat(65)]){
  const out=join(work,'invalid.dll');
  const p=spawnSync('dotnet',[compiler,'--assembly-name='+bad,source,out],{encoding:'utf8',timeout:30000});
  assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,64);assert.match(p.stderr,/E_ASSEMBLY_NAME/);assert.ok(!existsSync(out));
 }
 let values=0,traps=0;const refs=[],aliases=[],calls=[],expected=[],digests=[];
 for(let i=0;i<selected.length;i++){
  const {r,form}=selected[i],name='AttoCase_'+shard+'_'+i,id=r.id+'-'+form,dll=join(work,name+'.dll');
  writeFileSync(source,sourceFor(r,form));run('dotnet',[compiler,'--assembly-name='+name,source,dll],30000);
  assert.ok(statSync(dll).size>0);
  const digest=hash(dll),repeat=join(work,'repeat_'+name+'.dll');
  run('dotnet',[compiler,'--assembly-name='+name,source,repeat],30000);assert.equal(hash(repeat),digest);rmSync(repeat);
  refs.push('<Reference Include="'+name+'"><HintPath>'+name+'.dll</HintPath><Aliases>'+name+'</Aliases><Private>true</Private></Reference>');
  aliases.push('extern alias '+name+';');
  calls.push('try { System.Console.WriteLine("'+id+'="+ '+name+'::AttoGenerated.Functions.main().ToString(System.Globalization.CultureInfo.InvariantCulture)); } catch(System.OverflowException){System.Console.WriteLine("'+id+'=E_OVERFLOW");}');
  expected.push(id+'='+(r.expected.outcome==='trap'?'E_OVERFLOW':r.expected.value));
  digests.push(id+' '+digest);if(r.expected.outcome==='trap')traps++;else values++;
 }
 writeFileSync(join(work,'Host.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><TreatWarningsAsErrors>true</TreatWarningsAsErrors><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup><ItemGroup>'+refs.join('')+'</ItemGroup></Project>');
 writeFileSync(join(work,'Program.cs'),aliases.join('\n')+'\n'+calls.join('\n'));
 run('dotnet',['publish','Host.csproj','-c','Release','-r','linux-x64','-o','out']);
 const host=join(work,'out','Host');
 assert.match(run('readelf',['-h',host]).stdout,/ELF64/);
 assert.ok(!existsSync(join(work,'out','Host.dll'))&&!existsSync(join(work,'out','Host.runtimeconfig.json')));
 mkdirSync(join(work,'isolated'));copyFileSync(host,join(work,'isolated','Host'));
 assert.deepEqual(readdirSync(join(work,'isolated')),['Host']);
 for(let n=0;n<2;n++){const result=run('./Host',[],30000,join(work,'isolated'));assert.equal(result.stderr,'');assert.equal(result.stdout,expected.join('\n')+'\n');}
 for(const d of digests)console.log('BATCH_CASE '+d);
 console.log(JSON.stringify({shard,cases:selected.length,values,traps,invocations:selected.length*2,artifact:hash(host),invalidNames:6}));
}finally{rmSync(work,{recursive:true,force:true});}
