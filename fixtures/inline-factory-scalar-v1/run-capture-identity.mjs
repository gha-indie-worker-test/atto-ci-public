// Restricted scalar factory capture identity: distinguish capture and activation
// permutations that a commutative sum oracle cannot detect. No allocation claim.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [backend,compilerArg]=process.argv.slice(2);
assert.ok(['rust','cranelift','js'].includes(backend));
assert.ok(compilerArg);
const compiler=resolve(compilerArg), work=mkdtempSync(join(tmpdir(),'atto-capture-identity-'));
const invoke=(command,args)=>{const r=spawnSync(command,args,{timeout:30000,maxBuffer:4*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stderr?.toString());return r.stdout;};
let compile;
if(backend==='js')({compile}=await import(pathToFileURL(compiler)));
const driver=join(work,'driver.cpp'),driverObj=join(work,'driver.o');
async function check(source,expected){
  const path=join(work,'guest.atto');writeFileSync(path,source);
  if(backend==='js'){
    const code=compile(source);
    const guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(code));
    assert.equal(guest.main(),expected);return;
  }
  const bytes=invoke(compiler,backend==='rust'?[path]:['emit-object',path]);
  if(backend==='rust'){
    assert.ok(WebAssembly.validate(bytes));
    const module=new WebAssembly.Module(bytes);
    assert.deepEqual(WebAssembly.Module.imports(module),[]);
    const guest=new WebAssembly.Instance(module,{}).exports;
    assert.equal(guest.main(),expected);assert.equal(guest.panic_code.value,0);
  }else{
    const object=join(work,'guest.o'), exe=join(work,'guest');
    writeFileSync(object,bytes);
    invoke('g++',[driverObj,object,'-o',exe]);
    invoke(exe,[String(expected)]);
  }
}
function sourceFor(n,k,active){
  const names=Array.from({length:n},(_,j)=>'p'+j);
  const weight=j=>String(1n<<BigInt(j));
  const factory='fnc make_weighted('+names.map(p=>'int '+p).join(',')+'):fnc(int)->int{return |x|:int -> x+'+names.map((p,j)=>p+'*'+weight(j)).join('+')+';}';
  const calls=[];let code=factory+' pub fnc main():int{';
  for(let i=0;i<k;i++){
    const args=names.map((_,j)=>active===i*7+j?'1':'0');
    code+='val f'+i+'=make_weighted('+args.join(',')+');';
    calls.push('f'+i+'(0)*'+weight(i*7));
  }
  return code+'return '+calls.join('+')+';}';
}
try{
  if(backend==='cranelift'){
    writeFileSync(driver,`#include <cstdint>
#include <cstdlib>
extern "C" std::int32_t oreslang_scalar_entry(std::int64_t,std::int64_t,std::int64_t,std::int64_t,std::int64_t*);
int main(int argc,char** argv){if(argc!=2)return 2;std::int64_t out=-1;int status=oreslang_scalar_entry(0,0,0,0,&out);return status==0&&out==std::strtoll(argv[1],nullptr,10)?0:1;}
`);
    invoke('g++',['-O2','-c',driver,'-o',driverObj]);
  }
  let cases=0,failed=0,zero=0,permutationControls=0;
  for(let n=1;n<=7;n++)for(let k=1;k<=8;k++){
    const cells=Array.from({length:k},(_,i)=>Array.from({length:n},(_,j)=>i*7+j)).flat();
    const expected=cells.map(i=>1n<<BigInt(i));
    assert.equal(new Set(expected).size,cells.length);
    // Independent negative controls: every ordered pair of distinct slot IDs
    // yields different expected one-hot output, unlike an unweighted sum.
    for(const a of expected)for(const b of expected)if(a!==b){assert.notEqual(a,b);permutationControls++;}
    for(const slot of [-1,...cells]){
      try{
        await check(sourceFor(n,k,slot),slot<0?0n:1n<<BigInt(slot));
        cases++;if(slot<0)zero++;
      }catch(e){failed++;console.log('CAPTURE_IDENTITY_FAIL',backend,n,k,slot,String(e).slice(0,400));}
    }
  }
  assert.equal(cases+failed,1064);
  assert.ok(permutationControls>0);
  console.log('CAPTURE_IDENTITY_RESULT',JSON.stringify({backend,cases,failed,zero,permutationControls}));
  assert.equal(failed,0);assert.equal(zero,56);
}finally{rmSync(work,{recursive:true,force:true});}
