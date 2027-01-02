import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const compiler=resolve(process.argv[2]);
const root=mkdtempSync(join(tmpdir(),'typed-braced-guard-'));
const run=(args)=>{const r=spawnSync('dotnet',args,{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
const ok=(args)=>{const r=run(args);assert.equal(r.status,0,r.stdout+r.stderr);return r;};
const positive=[
 ['true','pub fnc main(): int { if true { return 42; } return 0; }',42],
 ['false','pub fnc main(): int { if false { return 0; } return 42; }',42],
 ['legacy','pub fnc main(): int { if true then return 42; fi return 0; }',42],
 ['lazy','pub fnc choose(int a): int { if false { return a+1; } return 42; } pub fnc main(): int { return choose(9223372036854775807); }',42],
 ['helper','pub fnc choose(int a): int { if a > 0 { return 42; } return 0; } pub fnc main(): int { return choose(1); }',42],
 ['mixed','pub fnc main(): int { if false then return 0; fi if true { return 42; } return 1; }',42],
 ['selected-value','pub fnc main(): int { if true { return -9223372036854775807 - 1; } return 0; }','-9223372036854775808']
];
const nested=[
 ['else','pub fnc main(): int { if false { return 0; } else { return 42; } }',42],
 ['nested','pub fnc main(): int { if true { if true { return 42; } } return 0; }',42],
 ['fallthrough','pub fnc main(): int { if true { if false { return 0; } } else { return 1; } return 42; }',42],
 ['nested-else','pub fnc main(): int { if true { if false { return 0; } else { return 42; } } else { return 1; } }',42],
 ['else-fallthrough','pub fnc main(): int { if false { return 1; } else { if false { return 0; } } return 42; }',42],
 ['nested-legacy','pub fnc main(): int { if true { if false then return 1; fi return 42; } return 0; }',42]
];
positive.push(...nested);
const negative=[
 ['nonbool','pub fnc main(): int { if 1 { return 42; } return 0; }'],
 ['dynamic-division','pub fnc choose(int divisor): int { if false { return 1/divisor; } return 42; } pub fnc main(): int { return choose(0); }'],
 ['literal-zero','pub fnc main(): int { if false { return 1/0; } return 42; }'],
 ['wrong-value','pub fnc main(): int { if false { return true; } return 42; }'],
 ['missing-brace','pub fnc main(): int { if true { return 42; return 0; }'],
 ['stray-fi','pub fnc main(): int { if true { return 42; } fi return 0; }'],
 ['missing-fi','pub fnc main(): int { if true then return 42; return 0; }'],
 ['unreachable-after-else','pub fnc main(): int { if true { return 42; } else { return 0; } return 1; }'],
 ['missing-return','pub fnc main(): int { if true { if true { return 42; } } }'],
 ['nested-unselected-type','pub fnc main(): int { if false { if true { return true; } } return 42; }'],
 ['nested-unbound','pub fnc main(): int { if false { if true { return missing_symbol; } } return 42; }'],
 ['empty-fallthrough','pub fnc main(): int { if true {} }'],
 ['statement-budget','pub fnc main(): int { '+('if false { return 0; } '.repeat(32))+'return 42; }'],
 ['depth-budget','pub fnc main(): int { '+('if true { '.repeat(17))+'return 42; '+('} '.repeat(17))+'return 0; }']
];
try{
 for(const [id,source,want] of positive){
  const work=join(root,id);mkdirSync(work);const input=join(work,'case.atto'),dll=join(work,'AttoGuest.dll');writeFileSync(input,source+'\n');
  ok([compiler,'--typed-scalar-v1',input,dll]);const bytes=readFileSync(dll);assert.equal(bytes.subarray(0,2).toString(),'MZ');
  const project=join(work,'Host.csproj');
  writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
  writeFileSync(join(work,'Program.cs'),'System.Console.WriteLine(AttoGenerated.Functions.main());');
  ok(['build',project,'-c','Release','-o',join(work,'out')]);
  const guest=ok([join(work,'out','Host.dll')]);assert.equal(guest.stdout,String(want)+'\n');assert.equal(guest.stderr,'');
  console.log(JSON.stringify({id,outcome:'GUEST_PASS',cil_sha256:createHash('sha256').update(bytes).digest('hex')}));
 }
 for(const [id,source] of negative){
  const input=join(root,id+'.atto'),dll=join(root,id+'.dll');writeFileSync(input,source+'\n');
  const r=run([compiler,'--typed-scalar-v1',input,dll]);assert.equal(r.status,2,r.stdout+r.stderr);assert.ok(r.stderr.trim());assert.ok(!existsSync(dll));console.log(JSON.stringify({id,outcome:'EXPECTED_REJECTION',diagnostic:r.stderr.trim()}));
 }
 console.log(JSON.stringify({guests:positive.length,negative:negative.length}));
}finally{rmSync(root,{recursive:true,force:true});}
