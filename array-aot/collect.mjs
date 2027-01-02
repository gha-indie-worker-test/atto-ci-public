#!/usr/bin/env node
// The suites compile one guest at a time, including expected denials.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const {NET_EMITTER,WASM_EMITTER,NET_BATCH}=process.env;
const [input,flag,output]=process.argv.slice(2);
assert.equal(flag,'-o');
const lines=join(NET_BATCH,'calls');
const id=existsSync(lines)?readFileSync(lines,'utf8').trim().split('\n').length:0;
const file=join(NET_BATCH,'Guest'+id+'.cs');
function invoke(command,out){
  const p=spawnSync(command,[input,flag,out],{encoding:'utf8',timeout:15000});
  assert.ifError(p.error);
  assert.equal(p.signal,null,p.stderr);
  return p;
}
const wasm=invoke(WASM_EMITTER,output);
const net=invoke(NET_EMITTER,file);
if(wasm.status!==0){
  const error=wasm.stderr.match(/\bE_(?:MOVED|BORROW)\b/)?.[0];
  assert.ok(error,wasm.stderr);
  assert.equal(net.status,1,net.stderr);
  assert.ok(net.stderr.includes(error),net.stderr);
  assert.ok(!existsSync(file));
  appendFileSync(join(NET_BATCH,'rejected'),error+'\n');
  process.stderr.write(wasm.stderr);
  process.exitCode=wasm.status;
}else{
  assert.equal(net.status,0,net.stderr);
  const mod=new WebAssembly.Module(readFileSync(output));
  const guest=new WebAssembly.Instance(mod,{}).exports;
  const value=guest.main();
  assert.equal(guest.panic_code.value,0);
  appendFileSync(lines,String(value)+'\n');
}
