import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const [arg]=process.argv.slice(2);assert.ok(arg);
const compiler=resolve(arg),tmp=mkdtempSync(join(tmpdir(),'atto-cil-bool-'));
function run(cmd,args,timeout=30000){const r=spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:16*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;}
function ok(cmd,args,timeout){const r=run(cmd,args,timeout);assert.equal(r.status,0,r.stdout+r.stderr);}
function source(a,op,index=0,kind='bool'){return 'fnc selector(): int {return '+index+';} pub fnc main(): void {val Array<'+kind+'> slots = ['+a.join(',')+']; val int index = selector(); '+op+' '+a.map((_,i)=>'stdio.println(slots['+i+']);').join(' ')+' return;}';}
const output=a=>a.join('\n')+'\n';
let runs=0,binaries=0,denials=0;
function guest(id,src,expected,extra=[]){
 const dir=join(tmp,id);mkdirSync(dir);const input=join(dir,'guest.atto'),dll=join(dir,'AttoGuest.dll');
 writeFileSync(input,src);ok('dotnet',[compiler,'--sequence-cil-v1',input,dll,'--allow-stdio']);
 const project=join(dir,'Host.csproj');
 writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><InvariantGlobalization>true</InvariantGlobalization><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
 writeFileSync(join(dir,'Program.cs'),'using System.Globalization; return args.Length == 0 ? AttoGenerated.Functions.SequenceClosedMain() : args.Length == 1 && long.TryParse(args[0],NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long i) ? AttoGenerated.Functions.SequenceRun(i) : 99;');
 ok('dotnet',['publish',project,'-c','Release','-r','linux-x64','-o',join(dir,'out')],300000);
 const isolated=join(dir,'isolated');mkdirSync(isolated);const exe=join(isolated,'Host');copyFileSync(join(dir,'out','Host'),exe);
 assert.equal(readFileSync(exe).subarray(0,4).toString('hex'),'7f454c46');binaries++;
 for(const [args,status,stdout] of [[[],0,expected],...extra]){
  const r=run(exe,args);assert.equal(r.status,status);assert.equal(r.stdout,stdout);assert.equal(r.stderr,'');runs++;
 }
}
function reject(src,mode='--sequence-cil-v1',permission=true){
 const input=join(tmp,'reject.atto'),dll=join(tmp,'reject.dll');writeFileSync(input,src);
 const r=run('dotnet',[compiler,mode,input,dll,...(permission?['--allow-stdio']:[])]);
 assert.equal(r.status,2,r.stderr);assert.match(r.stderr,permission?/E_SEQUENCE_PROFILE/:/E_PERMISSION/);assert.ok(!existsSync(dll));assert.ok(!existsSync(dll+'.tmp'));denials++;
}
try{
 guest('ascending',source([true,false,true,false],'Boolean.sort(slots);'),output([false,false,true,true]));
 guest('descending',source([false,true,false,true],'slots.sort_desc();'),output([true,true,false,false]));
 guest('singleton',source([false],'slots.sort();'),output([false]));
 const a=Array.from({length:16},(_,i)=>i%2===0);
 guest('sixteen',source(a,'slots.sort();'),output([...Array(8).fill(false),...Array(8).fill(true)]));
 const extra=[];for(let i=0;i<3;i++){const a=[true,false,true];a[i]=false;extra.push([[String(i)],0,output(a.sort((x,y)=>Number(y)-Number(x)))]);}
 for(const i of ['-1','3','9223372036854775807','-9223372036854775808'])extra.push([[i],10,'']);
 guest('write',source([true,false,true],'slots[index] = false; slots.sort(); slots.sort_desc();',2),output([true,false,false]),extra);
 guest('int-regression',source([3,-1,2],'Integer.sort(slots);',0,'int'),'-1\n2\n3\n');
 for(const op of ['Integer.sort(slots);','Boolean.sort(pair);','Boolean.sort(slots,slots);','slots.sort(index);','slots[index] = 0;','slots[index] = -1;','slots.sort_by(index);'])reject(source([true,false],op));
 reject(source([0,true],'slots.sort();'));reject(source([true,0],'slots.sort();',0,'int'));
 reject(source([true,false],'slots.sort();'),'--sequence-heap32-cil-v1');
 reject(source([true,false],'slots.sort();'),'--sequence-cil-v1',false);
 reject(source([true,false],'slots.sort();').replace('val Array<bool> slots = [true,false]','const slots = tuple(true,false)'));
 assert.deepEqual([runs,binaries,denials],[13,6,12]);
 console.log('NET_BOOLEAN_SORT_PASS native_runs='+runs+' aot_binaries='+binaries+' rejects='+denials);
}finally{rmSync(tmp,{recursive:true,force:true});}
