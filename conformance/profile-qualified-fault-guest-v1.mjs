// Hand-encoded Wasm boundary test. Not compiler-generated guest parity.
// Profile trust is a host-side assumption; this fixture does not authenticate it.
import assert from 'node:assert/strict';
const B='atto.browser.guest.v2', T='atto.task.v1';
const identities=['unclassified_terminal','integer_overflow','quantity_division_by_zero','heap_exhaustion','invalid_generator_state','generator_budget_exhaustion','logical_stack_exhaustion','refinement_violation','invalid_shift_distance','adt_expectation_failure'];
function classify(expected,reported,trusted,code){
  if(!trusted || expected!==reported) return identities[0];
  if(expected===B && code>=1 && code<=9) return identities[code];
  if(expected===T && code===7) return 'invalid_task_state';
  return identities[0];
}
// module (global (export "panic_code") (mut i32) (i32.const 0))
// (func (export "run") (param i32 i32) (local.get 0) (global.set 0)
//   (if (local.get 1) (then unreachable)))
const bytes=Uint8Array.from([
  0,97,115,109,1,0,0,0,
  1,6,1,0x60,2,0x7f,0x7f,0,
  3,2,1,0,
  6,6,1,0x7f,1,0x41,0,0x0b,
  7,20,2,10,112,97,110,105,99,95,99,111,100,101,3,0,3,114,117,110,0,0,
  10,14,1,12,0,0x20,0,0x24,0,0x20,1,4,0x40,0,0x0b,0x0b
]);
const mod=new WebAssembly.Module(bytes);
const i=new WebAssembly.Instance(mod);
const profiles=[B,T,'unknown'];
const codes=[-2147483648,-1,0,1,2,3,4,5,6,7,8,9,10,2147483647];
let invocations=0,terminal=0,normal=0,checks=0;
const mutants=[0,0,0];
for(const expected of profiles) for(const reported of profiles) for(const trusted of [false,true]) for(const code of codes) for(const traps of [false,true]) {
  let outcome='normal_return';
  try { i.exports.run(code,Number(traps)); }
  catch(e){ assert(e instanceof WebAssembly.RuntimeError); outcome=classify(expected,reported,trusted,i.exports.panic_code.value); }
  invocations++; if(traps)terminal++;else normal++;
  const verified=trusted&&expected===reported;
  const oracle=!traps?'normal_return':verified&&expected===B&&code>=1&&code<=9?identities[code]:verified&&expected===T&&code===7?'invalid_task_state':identities[0];
  assert.equal(outcome,oracle); checks++;
  assert.equal(i.exports.panic_code.value,code); checks++;
  if((traps?classify(B,B,true,code):'normal_return')!==oracle)mutants[0]++;
  if((traps?classify(expected,reported,trusted,code):classify(expected,reported,trusted,code))!==oracle)mutants[1]++;
  if((traps?classify(expected,expected,true,code):'normal_return')!==oracle)mutants[2]++;
}
assert(mutants.every(n=>n>0));
console.log(JSON.stringify({invocations,terminal,normal,checks,mutants}));
