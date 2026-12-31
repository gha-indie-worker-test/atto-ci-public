// Same source, actual independent compilers, full-width result observation.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const [rustArg,llvmArg,clang,...extra]=process.argv.slice(2);
assert.ok(rustArg&&llvmArg&&clang&&!extra.length);
const rust=resolve(rustArg),llvm=resolve(llvmArg);
const work=mkdtempSync(join(tmpdir(),'atto-loop-parity-'));
const src=join(work,'guest.atto'),wasm=join(work,'guest.wasm'),repeat=join(work,'repeat.wasm'),ir=join(work,'guest.ll'),exe=join(work,'guest'),driver=join(work,'driver.c'),obj=join(work,'driver.o');
function run(cmd,args,timeout=30000){const r=spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});assert.ifError(r.error);return r;}
function ok(cmd,args){const p=run(cmd,args);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr);return p.stdout;}
try{
 writeFileSync(driver,`#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
extern int64_t atto_test_entry(void);
int main(void){return printf("%" PRId64 "\\n",atto_test_entry())<0;}
`);
 ok(clang,['-std=c11','-O2','-c',driver,'-o',obj]);
 let cases=0,wasmCalls=0,nativeCalls=0;
 for(const [a,b,c] of [[42n,7n,9n],[0n,1n,2n],[100n,200n,300n],[9223372036854775807n,11n,17n],[99n,99n,99n],[9007199254740993n,21n,34n]]){
  for(const first of [false,true])for(const second of [false,true])for(let shape=0;shape<4;shape++){
   const [body,want]=[
    ['while flag eq true do let int y=b; x=y; flag=false; done return x;',first?b:a],
    ['while flag eq true do let bool inner=second; while inner eq true do x=b; inner=false; done flag=false; done return x;',first&&second?b:a],
    ['for (let bool again=first; again eq true; again=false) { if second then x=b; continue; fi x=c; } return x;',first?(second?b:c):a],
    ['loop { if flag then x=b; flag=false; continue; fi if second then x=c; fi break; } return x;',second?c:first?b:a],
   ][shape];
   const source=`pub fnc main(): int { let int a=${a}; let int b=${b}; let int c=${c}; let bool first=${first}; let bool second=${second}; let bool flag=first; let int x=a; ${body} }\n`;
   try{
    writeFileSync(src,source);rmSync(wasm,{force:true});rmSync(repeat,{force:true});
    ok(rust,[src,'-o',wasm]);ok(rust,[src,'-o',repeat]);
    const bytes=readFileSync(wasm);assert.deepEqual(bytes,readFileSync(repeat));
    const mod=new WebAssembly.Module(bytes);
    for(let i=0;i<2;i++){assert.equal(new WebAssembly.Instance(mod,{}).exports.main(),want);wasmCalls++;}
    // Explicit standalone atto-llvm CLI, not the C++ oreslang-llvmc profile.
    rmSync(ir,{force:true});const again=join(work,'repeat.ll');rmSync(again,{force:true});
    ok(llvm,[src,'-o',ir,'--emit-llvm']);ok(llvm,[src,'-o',again,'--emit-llvm']);
    const generated=readFileSync(ir,'utf8');assert.equal(readFileSync(again,'utf8'),generated);
    assert.equal([...generated.matchAll(/^define i32 @main\(\)/gm)].length,1);
    const entry=generated.match(/^define i32 @main\(\) \{\nentry:\n  %answer = call i64 @(atto_func_[0-9]+)\(\)/m);
    assert.ok(entry,'standalone native wrapper and typed entry');
    assert.match(generated,new RegExp('^define [^\\n]*i64 @'+entry[1]+'\\(', 'm'));
    // Rename only the process wrapper; the actual guest function is unchanged.
    writeFileSync(ir,generated.replace(/^define i32 @main\(\)/m,'define i32 @atto_original_process_main()')+'\ndefine i64 @atto_test_entry() {\nentry:\n %result = call i64 @'+entry[1]+'()\n ret i64 %result\n}\n');
    for(const opt of ['-O0','-O2']){
     ok(clang,[opt,ir,obj,'-o',exe]);
     for(let i=0;i<2;i++){const p=run(exe,[],10000);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr);assert.equal(p.stderr,'');assert.equal(p.stdout,want+'\n');nativeCalls++;}
    }
    cases++;
   }catch(e){throw Error('loop case '+cases+' '+source,{cause:e});}
  }
 }
 let denied=0;
 for(const source of ['pub fnc main(): int { break; return 42; }','pub fnc main(): int { continue; return 42; }','pub fnc main(): int { while 1 do break; done return 42; }']){
  writeFileSync(src,source);rmSync(wasm,{force:true});rmSync(ir,{force:true});
  for(const [cmd,args,out] of [[rust,[src,'-o',wasm],wasm],[llvm,[src,'-o',ir,'--emit-llvm'],ir]]){
   const q=run(cmd,args);assert.equal(q.signal,null);assert.notEqual(q.status,0,source);assert.ok(!existsSync(out));denied++;
  }
 }
 assert.deepEqual({cases,wasmCalls,nativeCalls,denied},{cases:96,wasmCalls:192,nativeCalls:384,denied:6});
 console.log(JSON.stringify({cases,wasmCalls,nativeCalls,denied,identicalSource:true,llvmProfile:"standalone-atto-llvm"}));
}finally{rmSync(work,{recursive:true,force:true});}
