// Bounded scalar/stdio guest runner. No actor, state or host matcher imports.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export function executeGuest(bytes) {
  assert.ok(bytes.length <= 16 * 1024 * 1024, 'guest artifact too large');
  assert.ok(WebAssembly.validate(bytes), 'invalid Wasm');
  const module = new WebAssembly.Module(bytes);
  let memory, stdout = '';
  const append = s => {
    assert.ok(stdout.length + s.length <= 65536, 'stdout quota exceeded');
    stdout += s;
  };
  const atto = {
    print_i64: n => append(String(n)),
    print_bool: n => append(n ? 'true' : 'false'),
    print_newline: () => append('\n'),
    print_str: (ptr,len) => {
      assert.ok(memory instanceof WebAssembly.Memory, 'guest memory not bound');
      assert.ok(Number.isInteger(ptr) && Number.isInteger(len) && ptr >= 0 && len >= 0 && len <= 65536 && ptr + len <= memory.buffer.byteLength, 'invalid stdout span');
      append(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(memory.buffer,ptr,len)));
    }
  };
  for (const i of WebAssembly.Module.imports(module))
    assert.ok(i.module === 'atto' && i.kind === 'function' && Object.hasOwn(atto,i.name), 'ungranted guest import: '+i.module+'.'+i.name);
  const guest = new WebAssembly.Instance(module,{atto});
  memory = guest.exports.memory;
  assert.equal(typeof guest.exports.main,'function','guest main missing');
  assert.ok(guest.exports.panic_code instanceof WebAssembly.Global,'guest panic global missing');
  const value = guest.exports.main();
  assert.ok(typeof value === 'bigint' || Number.isSafeInteger(value),'invalid scalar result');
  assert.equal(Number(guest.exports.panic_code.value),0,'guest panic');
  return {value:String(value),stdout};
}
if (process.argv[2]) {
  const result = executeGuest(readFileSync(process.argv[2]));
  process.stdout.write(JSON.stringify(result)+'\n');
}
