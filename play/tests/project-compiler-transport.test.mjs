import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCompiler, encodeProjectV1, encodeProjectPackageV1, decodeProjectErrorFileV1, projectDiagnosticOffset} from '../src/compiler.js';

test('ATP1 encodes byte lengths, exact file paths and sources',()=>{
  const files=[['src/main.atto','\ufeff// café 😀\npub fnc main(): int {return 42;}'],['src/math.atto','']];
  const bytes=Buffer.from(encodeProjectV1(files,0));
  assert.equal(bytes.subarray(0,4).toString(),'ATP1');
  assert.equal(bytes.readUInt16LE(4),2);
  assert.equal(bytes.readUInt16LE(6),0);
  let i=8;
  for(const [path,source] of files) {
    const p=bytes.readUInt16LE(i),s=bytes.readUInt32LE(i+2); i+=6;
    assert.equal(p,Buffer.byteLength(path)); assert.equal(s,Buffer.byteLength(source));
    assert.equal(bytes.subarray(i,i+p).toString(),path); i+=p;
    assert.equal(bytes.subarray(i,i+s).toString(),source); i+=s;
  }
  assert.equal(i,bytes.length);
  assert.equal(encodeProjectV1(files,1)[6],1);
});
test('host rejects path escapes, ambiguous paths, duplicates and oversized or malformed inputs',()=>{
  for(const path of ['../a.atto','/a.atto','a//b.atto','a/./b.atto','a/../b.atto','a\\b.atto','http:a.atto','.atto','a.txt'])
    assert.throws(()=>encodeProjectV1([[path,'x']],0),/E_IMPORT_PATH/);
  assert.throws(()=>encodeProjectV1([['a.atto',''],['a.atto','']],0),/E_DUPLICATE/);
  assert.throws(()=>encodeProjectV1([['a.atto','\ud800']],0),/E_UTF8/);
  assert.throws(()=>encodeProjectV1([['a.atto','x'.repeat(65536)]],0),/E_SOURCE_LIMIT/);
  assert.throws(()=>encodeProjectV1([['a.atto','é'.repeat(30)]],0,64),/E_SOURCE_LIMIT/);
  assert.throws(()=>encodeProjectV1([],0),/E_PROJECT_FORMAT/);
  assert.throws(()=>encodeProjectV1([['a.atto','']],1),/E_PROJECT_FORMAT/);
});
const files=[['main.atto','use namespace demo; import * as math from "./math.atto"; pub fnc main(): int {return math.double(21);}'],['math.atto','use namespace math; pub fnc double(int x): int {return x+x;}']];
test('ATM1 carries exact manifest bytes alongside a bounded source snapshot',async()=>{
  const manifest = '[package]\nname = "demo"\nversion = "0.1.0"\n';
  const bytes = Buffer.from(encodeProjectPackageV1(files, 0, manifest));
  const manifestLength = bytes.readUInt16LE(4);
  assert.equal(bytes.subarray(0,4).toString(), 'ATM1');
  assert.equal(bytes.subarray(6,6+manifestLength).toString(), manifest);
  assert.deepEqual(bytes.subarray(6+manifestLength), Buffer.from(encodeProjectV1(files,0)));
  assert.throws(()=>encodeProjectPackageV1(files,0,manifest,bytes.length-1),/E_SOURCE_LIMIT/);
  assert.throws(()=>encodeProjectPackageV1(files,0,'é'.repeat(4097)),/E_MANIFEST/);
  assert.throws(()=>encodeProjectPackageV1(files,0,'\ud800'),/E_MANIFEST/);
  const compiler = await createCompiler(await readFile(new URL('../public/atto_compiler.wasm',import.meta.url)));
  if (!compiler.supportsProjectPackageV1) {
    const result = compiler.compileProjectPackage(files, 0, manifest);
    assert.equal(result.ok, false);
    assert.match(result.diagnostics[0].message, /E_PROJECT_UNSUPPORTED/);
    assert.equal('wasm' in result, false);
  }
});

test('pinned compiler never silently falls back to single-source evaluation',async()=>{
  const c=await createCompiler(await readFile(new URL('../public/atto_compiler.wasm',import.meta.url)));
  const result=c.compileProject(files);
  if (!c.supportsProjectV1) {
    assert.equal(result.ok,false);
    assert.match(result.diagnostics[0].message,/E_PROJECT_UNSUPPORTED/);
    assert.equal('wasm' in result,false);
  } else {
    assert.equal(result.ok,true);
    const {instance}=await WebAssembly.instantiate(result.wasm,{});
    assert.equal(instance.exports.main(),42n);
  }
  assert.equal(c.compile('pub fnc main(): int {return 0;}').ok,true);
});

test('project diagnostic ordinals are bounded and unknown is not the entry file',()=>{
  for (let n=1;n<=16;n++) {
    assert.equal(decodeProjectErrorFileV1(0,n),null);
    for(let i=1;i<=n;i++) assert.equal(decodeProjectErrorFileV1(i,n),i-1);
    for(const bad of [-1,n+1,NaN,1.5,'1',null]) assert.throws(()=>decodeProjectErrorFileV1(bad,n),/ordinal/);
  }
  for(const bad of [0,17,NaN,1.5]) assert.throws(()=>decodeProjectErrorFileV1(0,bad),/ordinal/);
});

test('diagnostic scalar coordinates map exactly to UTF-16 cursor offsets',()=>{
  const source='a😀é\t\r\nβ𐐀z\n';
  for(const [line,column,offset] of [[1,1,0],[1,2,1],[1,3,3],[1,4,4],[1,5,5],[1,6,6],[2,1,7],[2,2,8],[2,3,10],[2,4,11],[3,1,12]])
    assert.equal(projectDiagnosticOffset(source,line,column),offset);
  for(const [line,column] of [[0,1],[4,1],[1,0],[1,7],[2,5],[3,2],[1,1.5],[NaN,1]])
    assert.equal(projectDiagnosticOffset(source,line,column),null);
  assert.equal(projectDiagnosticOffset('',1,1),0);
  assert.equal(projectDiagnosticOffset('e\u0301',1,3),2);
});


test('transitive entry point is separately capability gated with no fallback',async()=>{
  const c=await createCompiler(await readFile(new URL('../public/atto_compiler.wasm',import.meta.url)));
  if (!c.supportsProjectTransitiveV1) {
    const r=c.compileProjectTransitive(files);
    assert.equal(r.ok,false);
    assert.match(r.diagnostics[0].message,/E_PROJECT_UNSUPPORTED/);
    assert.equal('wasm' in r,false);
  }
  assert.equal(c.compile('pub fnc main(): int {return 0;}').ok,true);
});
