// `int a` and `a: int` are the same parameter, so both must give the same guest.
// Usage: node tests/parameter-order-cil.mjs path/Atto.Cil.Compiler.dll
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const compiler=resolve(process.argv[2]);
const root=mkdtempSync(join(tmpdir(),'parameter-order-cil-'));
let next=0;
const compile=(mode,source)=>{
 const work=join(root,String(next++));mkdirSync(work);
 const input=join(work,'case.atto'),dll=join(work,'AttoGuest.dll');writeFileSync(input,source+'\n');
 const r=spawnSync('dotnet',[compiler,...mode,input,dll],{encoding:'utf8',timeout:120000});
 assert.ifError(r.error);
 return {work,dll,status:r.status,stderr:r.stderr,bytes:existsSync(dll)?readFileSync(dll):null};
};
const run=guest=>{
 const project=join(guest.work,'Host.csproj');
 writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath></Reference></ItemGroup></Project>');
 writeFileSync(join(guest.work,'Program.cs'),'System.Console.WriteLine(AttoGenerated.Functions.main());');
 const build=spawnSync('dotnet',['build',project,'-c','Release','-o',join(guest.work,'out')],{encoding:'utf8',timeout:120000});
 assert.equal(build.status,0,build.stdout+build.stderr);
 const r=spawnSync('dotnet',[join(guest.work,'out','Host.dll')],{encoding:'utf8',timeout:60000});
 assert.equal(r.status,0,r.stderr);
 return r.stdout;
};
const typed=['--typed-scalar-v1'];
const pick=params=>`fnc pick(${params}): int { return a - b; } pub fnc main(): int { return pick(50, 8); }`;
const choose=params=>`fnc choose(${params}): int { if yes then return a; fi return 0; } pub fnc main(): int { return choose(true, 42); }`;
const stage=param=>`pub fnc main(): int { return 41 |> fnc add_one(${param}): int { return x + 1; }; }`;
const same=[
 ['direct',[],pick,['int a, int b','a: int, b: int','int a, b: int','a: int, int b']],
 ['typed',typed,pick,['int a, int b','a: int, b: int','int a, b: int','a: int, int b']],
 ['typed-bool',typed,choose,['bool yes, int a','yes: bool, a: int','bool yes, a: int']],
 ['named-stage',[],stage,['int x','x: int']]
];
const rejected=[
 [[],pick('a: int, a: int'),'E_DUP_PARAM'],
 [[],pick('int a, a: int'),'E_DUP_PARAM'],
 [typed,pick('int a, a: int'),'E_DUP_PARAM'],
 [[],pick('a: , b: int'),'E_PARSE'],
 [[],pick('int: int, b: int'),'E_NAME'],
 [typed,pick('int a: int, b: int'),'E_'],
 [[],'fnc pick(','E_PARSE'],
 [[],'fnc pick(a','E_PARSE'],
 [[],'fnc pick(a:','E_PARSE'],
 [typed,'fnc pick(','E_TYPE'],
 [typed,'fnc pick(int a, ','E_TYPE'],
 [[],'pub fnc main(): int { return 41 |> fnc add_one(','E_PARSE']
];
try{
 for(const [id,mode,make,orders] of same){
  const guests=orders.map(order=>compile(mode,make(order)));
  guests.forEach((g,i)=>assert.equal(g.status,0,`${id} (${orders[i]}): ${g.stderr}`));
  const outputs=guests.map(run);
  outputs.forEach((out,i)=>assert.equal(out,'42\n',`${id} (${orders[i]})`));
  console.log(JSON.stringify({id,orders:orders.length,outcome:'GUEST_PASS'}));
 }
 for(const [mode,source,code] of rejected){
  const g=compile(mode,source);
  assert.equal(g.status,2,source+g.stderr);assert.ok(g.stderr.includes(code),source+': '+g.stderr);assert.equal(g.bytes,null);
 }
 console.log(JSON.stringify({id:'rejected',count:rejected.length,outcome:'EXPECTED_REJECT'}));
}finally{rmSync(root,{recursive:true,force:true});}
