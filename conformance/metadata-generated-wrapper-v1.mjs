// Source-free code-generation witness; not an Atto compiler or guest receipt.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const min = -(1n << 63n), max = (1n << 63n) - 1n;
const contexts = [[0n,0n],[1n,0n],[-1n,0n],[2n,1n],[-2n,-1n],[1n,max],[1n,min],[0n,42n]];
const args = [min,min+1n,-2n,-1n,0n,1n,2n,max-1n,max];
const fit = n => n >= min && n <= max ? n : null;
const value = (i,x) => { const [s,b] = contexts[i]; const m = fit(s*x); return m === null ? null : fit(m+b); };
const literal = n => n === min ? 'INT64_MIN' : n === max ? 'INT64_MAX' : `${n}LL`;
const cases = [], expected = [];
for (let i=0;i<contexts.length;i++) for (let j=0;j<contexts.length;j++)
for (const x of args) for (const y of args) for (let op=0;op<3;op++) {
  cases.push(`${i} ${j} ${x} ${y} ${op}`);
  const a = value(i,x);
  if (a === null) { expected.push('trap 1'); continue; }
  const b = value(j,y);
  if (b === null) { expected.push('trap 2'); continue; }
  const v = fit(op===0 ? a+b : op===1 ? a-b : a*b);
  expected.push(v===null ? 'trap 2' : `${v} 2`);
}
function generated(mutation) {
  const wrappers = contexts.map(([s,b],i) => `static Result wrapper_${i}(std::int64_t x) { ++calls; std::int64_t t=0,v=0; if (__builtin_mul_overflow(x,${literal(s)},&t) || __builtin_add_overflow(t,${literal(b)},&v)) return {false,0}; return {true,v}; }`).join('\n');
  return `#include <cstdint>
#include <iostream>
struct Result { bool ok; std::int64_t value; };
static int calls;
${wrappers}
// Function-pointer table belongs only to the differential test driver.
static Result (*const entry[])(std::int64_t)={${contexts.map((_,i)=>`wrapper_${i}`).join(',')}};
int main(){ int i,j,op; std::int64_t x,y; while(std::cin>>i>>j>>x>>y>>op){ calls=0;
  auto a=entry[i](x);
  ${mutation==='early' ? 'auto b=entry[j](y);' : ''}
  if(!a.ok){std::cout<<"trap "<<calls<<'\\n';continue;}
  ${mutation==='early' ? '' : `auto b=entry[${mutation==='swap' ? 'i' : 'j'}](y);`}
  if(!b.ok){std::cout<<"trap "<<calls<<'\\n';continue;}
  std::int64_t v=0; bool trap=op==0?__builtin_add_overflow(a.value,b.value,&v):op==1?__builtin_sub_overflow(a.value,b.value,&v):__builtin_mul_overflow(a.value,b.value,&v);
  if(trap) std::cout<<"trap "<<calls<<'\\n'; else std::cout<<v<<' '<<calls<<'\\n';
} }
`;
}
const tmp = mkdtempSync(join(tmpdir(),'atto-wrapper-'));
function run(compiler, flags, mutation='none') {
  const source=join(tmp,`${mutation}.cpp`), binary=join(tmp,'test');
  writeFileSync(source,generated(mutation));
  const compile=spawnSync(compiler,[...flags,'-std=c++17','-Wall','-Wextra','-Wconversion','-Wpedantic','-Werror',source,'-o',binary],{encoding:'utf8'});
  assert.equal(compile.status,0,compile.stderr||String(compile.error));
  const result=spawnSync(binary,[],{input:cases.join('\n')+'\n',encoding:'utf8',maxBuffer:4*1024*1024});
  assert.equal(result.status,0,result.stderr||String(result.error));
  const actual=result.stdout.trimEnd().split('\n');
  assert.equal(actual.length,expected.length);
  return actual.filter((v,i)=>v!==expected[i]).length;
}
try {
  const gcc=process.env.CXX_GCC||'g++', clang=process.env.CXX_CLANG||'clang++';
  assert.equal(run(gcc,['-O2']),0);
  assert.equal(run(clang,['-O1','-fsanitize=address,undefined','-fno-omit-frame-pointer']),0);
  const swapped=run(gcc,['-O2'],'swap'), early=run(gcc,['-O2'],'early');
  assert(swapped>0 && early>0);
  console.log(`GENERATED_WRAPPER_HOST_ONLY per_toolchain=${cases.length} swap_detected=${swapped} early_detected=${early}`);
} finally { rmSync(tmp,{recursive:true,force:true}); }
