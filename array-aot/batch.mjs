import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const lines=file=>readFileSync(file,'utf8').trim().split('\n');
const results=lines('calls');
assert.equal(results.length,80);
assert.deepEqual(lines('rejected').sort(),['E_BORROW','E_BORROW','E_BORROW','E_MOVED']);
const checks=[];
function check(index,limit,status,value){
  checks.push(`
    result=-777;
    storage[0]=100;
    storage[${limit}+1]=101;
    code=Guest${index}.Run(storage.AsSpan(1,${limit}),ref result);
    if (code!=${status} || result!=${value}L || storage[0]!=100 || storage[${limit}+1]!=101)
      throw new Exception($"guest ${index} limit ${limit} got {code} {result}");`);
}
results.forEach((v,i)=>{
  assert.ok(existsSync('Guest'+i+'.cs'));
  assert.match(v,/^(42|7)$/);
  check(i,1048576,0,v);
});
let id=results.length;
function emit(text,error){
  const source='case.atto',file='Guest'+id+'.cs';
  writeFileSync(source,text);
  const p=spawnSync(process.env.NET_EMITTER,[source,'-o',file],{encoding:'utf8',timeout:15000});
  assert.ifError(p.error);
  assert.equal(p.status,error?1:0,p.stderr);
  if(error){
    assert.ok(p.stderr.includes(error),p.stderr);
    assert.ok(!existsSync(file));
  }else return id++;
}
const sample=emit('pub fnc main(): int { val a = [1.5]; if a[0] eq 1.5 do return 42; fi return 1; }');
check(sample,32,0,42);
for(const n of [0,31,1048577])check(sample,n,3,-777);
for(const i of ['-1','1','4294967296','9223372036854775807']){
  const j=emit('fnc read_at(Array<float> a, int i): int { if a[i] eq 1.5 do return 42; fi return 1; } pub fnc main(): int { val a = [1.5]; return read_at(a,'+i+'); }');
  check(j,32,10,-777);
}
check(emit('pub fnc main(): int { val a = [1.0]; let int i = 9223372036854775807; return i + a.size; }'),32,1,-777);
check(emit('pub fnc main(): int { val a = [1.0]; val b = [2.0]; a.add(3.0); if a[1] neq 3.0 || b[0] neq 2.0 do return 1; fi return 42; }'),128,0,42);
check(emit('pub fnc main(): int { val a = [1.0]; let int i = 4294967296; a[i] = 0.0; return 0; }'),32,10,-777);
check(emit('pub fnc main(): int { val a = [1.0]; val b = [2.0]; a.add(3.0); return a.size; }'),79,3,-777);
emit('fnc recurse(int x): int { return recurse(x); } pub fnc main(): int { val a = [1.0]; return recurse(a.size); }','E_ARRAY_IR');
emit('pub fnc main(): int { val a = [1.0]; stdio.println(a.size); return 0; }','E_CHECKED_IR_PROFILE');
writeFileSync('Program.cs',`
using System;
using System.Runtime.CompilerServices;
using AttoDense;
if (RuntimeFeature.IsDynamicCodeSupported || RuntimeFeature.IsDynamicCodeCompiled)
    throw new Exception("Native AOT required");
var storage=new byte[1048579];
long result;
int code;
for (int repeat=0; repeat<2; ++repeat) {
${checks.join('\n')}
}
Console.WriteLine("FP64_NET_NATIVEAOT_PASS dense=74 tape=6 controls=12 denials=6 invocations=${2*checks.length}");
`);
