// Independent BigInt oracle, candidate host profile, not Atto compiler parity.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const source = fileURLToPath(new URL('./shift-host-reference.c', import.meta.url));
const java = fileURLToPath(new URL('./CheckedShiftReference.java', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'atto-shift-'));
const xs = new Set([-2147483648,-2147483647,-1,0,1,2147483646,2147483647]);
for (let n=0; n<=31; n++) {
  const limit = 2 ** (31-n);
  for (const x of [-limit-1,-limit,-limit+1,limit-2,limit-1,limit]) {
    if (x>=-2147483648 && x<=2147483647) xs.add(x);
  }
}
const counts = [-2147483648,-33,-32,-1,...Array.from({length:32},(_,i)=>i),32,33,63,64,2147483647];
const pairs = [...xs].flatMap(x=>counts.map(n=>[x,n]));
let seed=0xaaff3471;
function next() { seed=(Math.imul(seed,1664525)+1013904223)|0; return seed; }
for(let i=0;i<4096;i++) { pairs.push([next(),next()]); pairs.push([next(),next()&31]); }
const expected = pairs.map(([x,n])=>{
  if(n<0||n>31) return 0n;
  const v=BigInt(x)*2n**BigInt(n);
  return v < -2147483648n || v > 2147483647n ? 0n : (1n<<32n)|BigInt.asUintN(32,v);
});
const input=pairs.map(p=>p.join(' ')).join('\n')+'\n';
function build(name, flags) {
  const output=join(dir,name);
  execFileSync('clang',['-std=c17','-Wall','-Wextra','-Werror',...flags,source,'-o',output],{stdio:'pipe'});
  return output;
}
function wasm(name, flags) {
  const binary=build(name,['--target=wasm32','-ffreestanding','-nostdlib','-Wl,--no-entry','-Wl,--export=checked_shift_i32',...flags]);
  const module=new WebAssembly.Module(readFileSync(binary));
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  return new WebAssembly.Instance(module).exports.checked_shift_i32;
}
function checkProgram(name, executable, args) {
  const actual=execFileSync(executable,args,{input,encoding:'utf8',maxBuffer:1024*1024}).trim().split('\n').map(BigInt);
  assert.deepEqual(actual,expected,name);
  console.log(`${name}: ${pairs.length} passed`);
}
try {
  for(const opt of ['-O0','-O2']) checkProgram('native '+opt,build('native'+opt,[opt,'-DATTO_NATIVE_DRIVER','-fsanitize=undefined','-fno-sanitize-recover=undefined']),[]);
  for(const opt of ['-O0','-O3']) {
    const run=wasm('wasm'+opt,[opt]);
    assert.deepEqual(pairs.map(([x,n])=>run(x,n)),expected);
    console.log(`wasm ${opt}: ${pairs.length} passed`);
  }
  execFileSync('javac',['-d',dir,java],{stdio:'pipe'});
  checkProgram('Java JVM','java',['-cp',dir,'CheckedShiftReference']);
  for(const variant of [1,2,3]) {
    const run=wasm('mutant'+variant,['-O2',`-DATTO_MUTATION=${variant}`]);
    const mismatches=pairs.filter(([x,n],i)=>run(x,n)!==expected[i]).length;
    assert.ok(mismatches>0,`mutation ${variant} survived`);
    console.log(`mutation ${variant}: rejected (${mismatches} mismatches)`);
  }
  console.log(`baseline comparisons: ${5*pairs.length}; valid: ${expected.filter(x=>x!==0n).length}; rejected: ${expected.filter(x=>x===0n).length}`);
} finally {rmSync(dir,{recursive:true,force:true});}
