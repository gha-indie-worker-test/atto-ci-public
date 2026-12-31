// Independent BigInt oracle for a C host reference, NOT Atto guest parity.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const source = fileURLToPath(new URL('./multiply-host-reference.c', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'atto-i32-mul-'));
const bounds = [-2147483648,-2147483647,-65536,-46341,-46340,-32768,-2,-1,0,1,2,32767,46340,46341,65536,2147483646,2147483647];
const pairs = bounds.flatMap(x => bounds.map(y => [x,y]));
let seed = 0x8c417e21;
function next() { seed = (Math.imul(seed,1664525)+1013904223)|0; return seed; }
for (let i=0; i<4096; i++) {
  pairs.push([next(),next()]);
  pairs.push([next(),next() >> 24]);
  pairs.push([next() >> 16,next() >> 16]);
}
const expected = pairs.map(([x,y]) => {
  const product = BigInt(x)*BigInt(y);
  return product < -2147483648n || product > 2147483647n ? 0n : (1n << 32n) | BigInt.asUintN(32,product);
});
const input = pairs.map(p => p.join(' ')).join('\n')+'\n';
function build(name, flags) {
  const output = join(dir,name);
  execFileSync('clang',['-std=c17','-Wall','-Wextra','-Werror',...flags,source,'-o',output],{stdio:'pipe'});
  return output;
}
function wasm(name, flags) {
  const output = build(name,['--target=wasm32','-ffreestanding','-nostdlib','-Wl,--no-entry','-Wl,--export=checked_mul_i32',...flags]);
  const module = new WebAssembly.Module(readFileSync(output));
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  return new WebAssembly.Instance(module).exports.checked_mul_i32;
}
try {
  for (const opt of ['-O0','-O2']) {
    const exe = build('native'+opt,[opt,'-DATTO_NATIVE_DRIVER','-fsanitize=undefined','-fno-sanitize-recover=undefined']);
    const actual = execFileSync(exe,[],{input,encoding:'utf8',maxBuffer:1024*1024}).trim().split('\n').map(BigInt);
    assert.deepEqual(actual,expected,`native ${opt}`);
    console.log(`native ${opt}: ${pairs.length} checks passed`);
  }
  for (const opt of ['-O0','-O3']) {
    const run = wasm('wasm'+opt,[opt]);
    assert.deepEqual(pairs.map(([x,y])=>run(x,y)),expected,`wasm ${opt}`);
    console.log(`wasm ${opt}: ${pairs.length} checks passed`);
  }
  for (const variant of [1,2,3]) {
    const run = wasm('mutant'+variant,['-O2',`-DATTO_MUTATION=${variant}`]);
    const mismatches = pairs.filter(([x,y],i)=>run(x,y)!==expected[i]).length;
    assert.ok(mismatches>0,`mutation ${variant} survived`);
    console.log(`mutation ${variant}: rejected (${mismatches} mismatches)`);
  }
  console.log(`total baseline comparisons: ${4*pairs.length}; valid: ${expected.filter(x=>x!==0n).length}; overflow: ${expected.filter(x=>x===0n).length}`);
} finally { rmSync(dir,{recursive:true,force:true}); }
