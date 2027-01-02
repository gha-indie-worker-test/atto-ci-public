import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const [compilerArg,fixtureArg]=process.argv.slice(2);
assert.ok(compilerArg&&fixtureArg);
const compiler=resolve(compilerArg),fx=resolve(fixtureArg),tmp=mkdtempSync(join(tmpdir(),'atto-cil-sort-'));
function run(cmd,args,timeout=30000){const r=spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:16*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;}
function ok(cmd,args,timeout){const r=run(cmd,args,timeout);assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout;}
function source(xs,op,extra='',decl='val Array<int> slots'){
 const seq=decl.startsWith('val')?'['+xs.join(',')+']':'tuple('+xs.join(',')+')';
 return `fnc selector(): int {return 0;} pub fnc main(): void {${decl} = ${seq}; val int index = selector(); ${extra}${op} ${xs.map((_,i)=>`stdio.println(slots[${i}]);`).join(' ')} return;}`;
}
const oracle=(xs,desc=false)=>xs.slice().sort((a,b)=>a===b?0:(a<b?-1:1)*(desc?-1:1)).join('\n')+'\n';
const pin=(id,sha)=>{const b=readFileSync(join(fx,id+'.atto'));assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),sha);return b.toString('utf8');};
let native=0,rejects=0,permissions=0;
function guest(id,src,expected,external=[]){
 const dir=join(tmp,id);mkdirSync(dir);const input=join(dir,'guest.atto'),dll=join(dir,'AttoGuest.dll');
 writeFileSync(input,src);
 assert.notEqual(run('dotnet',[compiler,'--sequence-cil-v1',input,dll]).status,0);assert.ok(!existsSync(dll));permissions++;
 ok('dotnet',[compiler,'--sequence-cil-v1',input,dll,'--allow-stdio']);
 const project=join(dir,'Host.csproj');
 writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><InvariantGlobalization>true</InvariantGlobalization><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
 writeFileSync(join(dir,'Program.cs'),'using System.Globalization; return args.Length == 0 ? AttoGenerated.Functions.SequenceClosedMain() : args.Length == 1 && long.TryParse(args[0],NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long i) ? AttoGenerated.Functions.SequenceRun(i) : 99;');
 ok('dotnet',['publish',project,'-c','Release','-r','linux-x64','-o',join(dir,'out')],300000);
 const isolated=join(dir,'isolated');mkdirSync(isolated);const exe=join(isolated,'Host');copyFileSync(join(dir,'out','Host'),exe);
 assert.equal(readFileSync(exe).subarray(0,4).toString('hex'),'7f454c46');
 for(const [args,status,stdout] of [[[],0,expected],...external]){
  const r=run(exe,args);assert.equal(r.status,status);assert.equal(r.stdout,stdout);assert.equal(r.stderr,'');native++;
 }
}
function reject(src,mode='--sequence-cil-v1'){
 const input=join(tmp,'reject.atto'),dll=join(tmp,'reject.dll');writeFileSync(input,src);
 const r=run('dotnet',[compiler,mode,input,dll,'--allow-stdio']);assert.equal(r.status,2,r.stderr);assert.match(r.stderr,/E_SEQUENCE_PROFILE/);assert.ok(!existsSync(dll));assert.ok(!existsSync(dll+'.tmp'));rejects++;
}
try{
 const asc=pin('bounded-i64-static-ascending','511767f5b6be97278ffe634f4be7a478d93347a2');
 const desc=pin('bounded-i64-generic-descending','fb47cbdb4eabdf5c0238419b797eedcc74355b77');
 guest('shared-asc',asc,'-1\n-1\n0\n2\n3\n');guest('shared-desc',desc,'3\n2\n0\n-1\n-1\n');
 const x=[9223372036854775807n,-9223372036854775808n,0n,-1n,2n,1n,4n,3n,6n,5n,8n,7n,10n,9n,-9n,0n];
 guest('extrema',source(x,'slots.sort();'),oracle(x));
 const a=[3n,1n,2n];const ext=[];
 for(let i=0;i<3;i++){const updated=a.slice();updated[i]=-7n;ext.push([[String(i)],0,oracle(updated,true)]);}
 for(const i of ['-1','3','9223372036854775807','-9223372036854775808'])ext.push([[i],10,'']);
 guest('mutate',source(a,'Integer.sort(slots); slots.sort_desc();','slots[index] = -7; '),'2\n1\n-7\n',ext);
 guest('legacy',source(a,''),'3\n1\n2\n');
 guest('singleton',source([42n],'slots.sort_desc();'),'42\n');
 reject(pin('bounded-i64-immutable-tuple-reject','23b7bde38805261606e69a43999acc639b24b2e8'));
 for(const op of ['Integer.sort(pair);','Integer.sort(slots,slots);','Integer.sort();','Integer.sort_desc(slots);','Boolean.sort(slots);','slots.sort(index);','slots.sort_by(index);','slots.sort_desc(index);','slots.sort;','slots.sort(); slots.unknown();'])reject(source(a,op));
 for(const op of ['Integer.sort(slots);','slots.sort();','slots.sort_desc();'])reject(source(a,op,'','const slots'));
 reject(source(a,'slots.sort();','','val Array<bool> slots'));
 reject(asc,'--sequence-heap32-cil-v1');
 assert.deepEqual([native,rejects,permissions],[13,16,6]);
 console.log(`NET_SORT_NATIVE_PASS native_runs=${native} compile_rejects=${rejects} permission_denials=${permissions} aot_binaries=6`);
}finally{rmSync(tmp,{recursive:true,force:true});}
