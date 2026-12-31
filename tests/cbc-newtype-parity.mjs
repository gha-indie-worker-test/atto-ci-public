// Explicit integration test. Requires both checked-out compilers, no fallback.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [js,bridge] = process.argv.slice(2);
const {compile} = await import(pathToFileURL(resolve(js,'src/compiler.mjs')));
const root = new URL('../',import.meta.url);
const read = path => readFileSync(new URL(path,root),'utf8');
const cases = JSON.parse(read('contracts/opaque-newtypes-bounds-const-generics-v1.json')).cases;
const expected=new Map([
  ['nominal-user-id',42n],['closed-port-boundaries',42n],['dynamic-port-try-from',42n],
  ['nominal-mix','E_NEWTYPE_MISMATCH'],['raw-base-assignment','E_NEWTYPE_CONSTRUCTION'],
  ['invalid-port-zero','E_RANGE_INVALID'],['empty-range','E_RANGE_INVALID'],
  ['unproven-predicate','E_RANGE_UNPROVEN']
]);
async function compare(input, expected) {
  const r = spawnSync(resolve(bridge),[],{input,timeout:10000});
  assert.ifError(r.error);
  if (typeof expected === 'string') {
    assert.equal(r.status,2);
    assert.equal(r.stdout.length,0);
    assert.equal(r.stderr.toString().split(' ')[0],expected);
    assert.throws(()=>compile(input),{name:'CompileError',code:expected});
    return;
  }
  assert.equal(r.status,0,r.stderr.toString());
  const {instance} = await WebAssembly.instantiate(r.stdout,{});
  const esm = await import('data:text/javascript;base64,'+Buffer.from(compile(input)).toString('base64'));
  assert.equal(esm.main(),expected);
  assert.equal(instance.exports.main(),expected);
  assert.equal(instance.exports.panic_code.value,0);
}
for(const [id,want] of expected) {
  const matches=cases.filter(c=>c.id===id);
  assert.equal(matches.length,1);
  const [c]=matches;
  const pass=typeof want==='bigint';
  assert.equal(c.kind,pass?'PASS':'REJECT');
  assert.equal(c.path,'fixtures/opaque-newtypes-bounds-const-generics-v1/'+(pass?'pass/':'fail/')+id+'.atto');
  if (pass) assert.equal(c.expected_exit,Number(want));
  else assert.equal(c.expected_error,want);
  await compare(read(c.path),want);
  console.log('PASS',id);
}
for(const n of [-1,0,1,42,65535,65536]) {
  const input = `define newtype Port(i64) where value gte 1 and value lte 65535; end
    fnc main() -> i64 {
      return match Port.try_from(${n}) over on Ok(p) -> p.to_base(), on Err(_) -> -1, end;
    }`;
  await compare(input,n>0 && n<=65535?BigInt(n):-1n);
  console.log('PASS dynamic',n);
}
for(const id of ['bool','u64','string','f64','i32','String','Option','Array','Pointer','Arc','Mutex']) {
  await compare(`define newtype ${id}(i64); fnc main() -> i64 {
      val ${id} x = ${id}.from_const(7); return x.to_base(); }`,'E_SYNTAX');
  console.log('PASS reserved',id);
}
await compare('define newtype ArrayId(i64); fnc main() -> i64 { val ArrayId x = ArrayId.from_const(7); return x.to_base(); }',7n);
console.log('PASS distinct ArrayId');
