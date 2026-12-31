#!/usr/bin/env node
// Usage: ATTO_BROWSER_COMPILER=/absolute/compiler.wasm node tests/cbc-rust-browser-v1.mjs
// The default batch runs only the guest cases. Static protocol acceptance
// cannot be inferred from this compiler's artifact-producing ABI.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {targets,compare} from './cbc-progressive-v1.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const bytes = readFileSync(process.env.ATTO_BROWSER_COMPILER);
const compiler = hash(bytes);
const module = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(module), []);

function observe({source,sha256}) {
  const {exports:api} = new WebAssembly.Instance(module);
  assert.equal(api.abi_version(),2);
  const input = Buffer.from(source);
  assert.equal(hash(input),sha256);
  assert.ok(input.length <= api.input_capacity());
  new Uint8Array(api.memory.buffer,api.input_ptr(),input.length).set(input);
  if (api.compile(input.length) !== 0) {
    assert.equal(api.result_length(),0);
    const memory = new Uint8Array(api.memory.buffer);
    const start = api.error_ptr(), end = memory.indexOf(0,start);
    assert.ok(end > start);
    const diagnostic = new TextDecoder('utf8',{fatal:true}).decode(memory.subarray(start,end)).split(':')[0];
    const phase = ['E_INIT','E_INIT_READ','E_INIT_ONCE','E_INIT_FLOW','E_IMMUTABLE','E_OWNERSHIP'].includes(diagnostic)
      ? 'semantic' : 'unclassified';
    return {sha256,kind:'reject',phase,diagnostic,artifact:false};
  }
  const guest = new WebAssembly.Module(new Uint8Array(api.memory.buffer,api.result_ptr(),api.result_length()));
  const imports = WebAssembly.Module.imports(guest);
  const env = Object.create(null);
  for (const {module,name,kind} of imports) {
    assert.equal(kind,'function');
    assert.ok(['atto','env'].includes(module),module);
    (env[module] ??= Object.create(null))[name] = () => {throw Error('unexpected guest import '+name)};
  }
  const {exports:g} = new WebAssembly.Instance(guest,env);
  const result = g.main();
  assert.equal(Number(g.panic_code.value),0);
  assert.ok(Number.isSafeInteger(Number(result)));
  return {sha256,kind:'value',value:Number(result)};
}

for (const row of targets()) {
  if (row.request.mode !== 'guest') continue;
  const {group,id,request} = row;
  try {
    const observed = observe(request);
    const match = compare(row,{status:0,stdout:JSON.stringify(observed)});
    const status = match ? 'MATCH' :
      observed.diagnostic === 'E_UNSUPPORTED' ? 'UNSUPPORTED' : 'MISMATCH';
    console.log(JSON.stringify({compiler,group,id,observed,status}));
    if (!match) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({compiler,group,id,sha256:request.sha256,error:String(error)}));
    process.exitCode = 1;
  }
}
