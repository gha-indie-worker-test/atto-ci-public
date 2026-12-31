import test from 'node:test';
import assert from 'node:assert/strict';
import {executeGuest} from './design-pattern-wasm-guest.mjs';
// Synthetic Wasm only: validates the host adapter, not Atto compiler support.
const header=[0,97,115,109,1,0,0,0];
const name=s=>[s.length,...Buffer.from(s)];
const sec=(id,a)=>[id,a.length,...a];
function moduleBytes({result=42,panic=0,hasPanic=true,hasMain=true,imp=false,trap=false}={}) {
  const types=sec(1,[1,0x60,0,1,0x7e]);
  const imports=imp?sec(2,[1,...name('env'),...name('bad'),0,0]):[];
  const funcs=sec(3,[1,0]);
  const global=hasPanic?sec(6,[1,0x7f,0,0x41,panic,0x0b]):[];
  const ex=sec(7,[Number(hasMain)+Number(hasPanic),...(hasMain?[...name('main'),0,Number(imp)]:[]),...(hasPanic?[...name('panic_code'),3,0]:[])]);
  const body=[0,...(trap?[0x00]:[0x42,result]),0x0b];
  const code=sec(10,[1,body.length,...body]);
  return Uint8Array.from([...header,...types,...imports,...funcs,...global,...ex,...code]);
}
test('scalar value',()=>assert.deepEqual(executeGuest(moduleBytes()),{value:'42',stdout:''}));
test('actual wrong value not fabricated',()=>assert.deepEqual(executeGuest(moduleBytes({result:41})),{value:'41',stdout:''}));
test('invalid Wasm rejects',()=>assert.throws(()=>executeGuest(Uint8Array.of(0)),/invalid Wasm/));
test('panic rejects',()=>assert.throws(()=>executeGuest(moduleBytes({panic:1})),/guest panic/));
test('missing main rejects',()=>assert.throws(()=>executeGuest(moduleBytes({hasMain:false})),/main missing/));
test('missing panic global rejects',()=>assert.throws(()=>executeGuest(moduleBytes({hasPanic:false})),/panic global missing/));
test('foreign host import rejects',()=>assert.throws(()=>executeGuest(moduleBytes({imp:true})),/ungranted guest import/));
test('oversized artifact rejects before validation',()=>assert.throws(()=>executeGuest(new Uint8Array(16*1024*1024+1)),/guest artifact too large/));
test('actual guest trap rejects',()=>assert.throws(()=>executeGuest(moduleBytes({trap:true})),WebAssembly.RuntimeError));
