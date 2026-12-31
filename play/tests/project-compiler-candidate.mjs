// Explicit candidate gate, never a fallback to pinned or JS compilation.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler} from '../src/compiler.js';
import {guestImports} from '../src/guest.js';
import {executeProgram} from './program-harness.mjs';
const path=process.env.ATTO_RUST_WASM_COMPILER;
assert.ok(path,'candidate compiler path required');
const bytes=await readFile(path);
const expectedDigest=process.env.ATTO_RUST_WASM_SHA256;
if (expectedDigest) assert.equal(createHash('sha256').update(bytes).digest('hex'),expectedDigest);
const compiler=await createCompiler(bytes);
assert.equal(compiler.supportsProjectV1,true);
const files=[['main.atto','use namespace demo; import * as math from "./math.atto"; import * as fee from "./fee.atto"; import * as tax from "./tax.atto"; import * as discount from "./discount.atto"; pub fnc main(): int {return math.double(20)+fee.amount()+tax.amount()-discount.amount();}'],['math.atto','use namespace math; fnc twice(int x): int {return x+x;} pub fnc double(int x): int {return twice(x);}'],['fee.atto','use namespace fee; pub fnc amount(): int {return 3;}'],['tax.atto','use namespace tax; pub fnc amount(): int {return 1;}'],['discount.atto','use namespace discount; pub fnc amount(): int {return 2;}']];
const result=compiler.compileProject(files);
assert.equal(result.ok,true,JSON.stringify(result.diagnostics));
const {instance}=await WebAssembly.instantiate(result.wasm,{});
assert.equal(instance.exports.main(),42n);
const failed=compiler.compileProject(files.slice(0,4));
assert.equal(failed.ok,false);
assert.equal('wasm' in failed,false);
assert.deepEqual(compiler.compileProject(files).wasm,result.wasm);
console.log('PASS: five project files via browser host transport -> real Rust compiler -> executed guest');

assert.equal(compiler.supportsProjectTransitiveV1, true);
assert.equal(compiler.supportsProjectPackageV1, true);
const manifest = '[package]\nname = "demo"\nversion = "0.1.0"\n';
const lanes = {
  direct: snapshot => compiler.compileProject(snapshot),
  transitive: snapshot => compiler.compileProjectTransitive(snapshot),
  package: snapshot => compiler.compileProjectPackage(snapshot, 0, manifest),
};
const moduleSource = 'export pub module Lib; define module Lib as pub fnc twice(int x): int { return x+x; } end';
const namespaceSource = 'use namespace lib; pub fnc twice(int x): int { return x+x; }';
const importCases = [
  {clause:'import module Lib from "./lib.atto";', call:'Lib.twice(21)', provider:moduleSource, supported:['package']},
  {clause:'import module Lib as L from "./lib.atto";', call:'L.twice(21)', provider:moduleSource, supported:['package']},
  {clause:'import namespace lib from "./lib.atto";', call:'lib.twice(21)', provider:namespaceSource, supported:Object.keys(lanes)},
  {clause:'import fnc twice from "./lib.atto";', call:'twice(21)', provider:namespaceSource, supported:Object.keys(lanes)},
  {clause:'import class Point from "./lib.atto";', call:'p.x', setup:'let p = new Point();',
    provider:'use namespace lib; pub define class Point as pub int x: 42; end', supported:['package']},
  {clause:'import class (A, B), fnc (four, nine) from "./lib.atto";',
    setup:'let a = new A(); let b = new B();', call:'a.x + b.y + four() + nine()',
    provider:`use namespace lib;
      pub define class A as pub int x: 10; end
      pub define class B as pub int y: 19; end
      pub fnc four(): int { return 4; }
      pub fnc nine(): int { return 9; }`, supported:['package']},
];
function mustReject(result, label) {
  assert.equal(result.ok, false, label);
  assert.equal(Object.hasOwn(result, 'wasm'), false, label);
  assert.match(result.diagnostics[0].message, /^E_[A-Z0-9_]+:/, label);
}
let runs = 0;
let denials = 0;
for (const {clause, call, provider, supported, setup = ''} of importCases) {
  const root = ['main.atto', `use namespace demo; ${clause} pub fnc main(): int { ${setup} return ${call}; }`];
  const snapshot = [root, ['lib.atto', provider]];
  for (const [name, compile] of Object.entries(lanes)) {
    const label = `${name}: ${clause}`;
    const result = compile(snapshot);
    if (!supported.includes(name)) {
      mustReject(result, label);
      denials++;
      continue;
    }
    assert.equal(result.ok, true, label + ' ' + JSON.stringify(result.diagnostics));
    const guest = await WebAssembly.instantiate(result.wasm, {});
    assert.equal(guest.instance.exports.main(), 42n, label);
    assert.deepEqual(compile(snapshot).wasm, result.wasm, label);
    mustReject(compile([root]), label + ' missing provider');
    runs++;
    denials++;
  }
}
console.log(`PASS: explicit import kinds across real compiler lanes (${runs} executed guests, ${denials} denials)`);

const catalog = JSON.parse(await readFile(new URL('../pattern-catalog.json', import.meta.url)));
const expectedPatterns = new Set(catalog.requalification.must_execute);
const deniedPatterns = new Set(catalog.requalification.structured_rejections);
// The historical split predates the reviewed source repairs. Keep all
// previous successes mandatory and require every repair to run as well.
for (const id of catalog.browser_repairs) {
  assert.ok(deniedPatterns.delete(id), 'repair must replace one historical denial: ' + id);
  expectedPatterns.add(id);
}
assert.equal(expectedPatterns.size, 68);
assert.equal(deniedPatterns.size, 0);
let patternRuns = 0;
let patternDenials = 0;
for (const entry of catalog.groups.flatMap(group => group.patterns)) {
  const source = await readFile(new URL(`../examples/patterns/${entry.id}.atto`, import.meta.url), 'utf8');
  const result = compiler.compile(source);
  if (deniedPatterns.has(entry.id)) {
    mustReject(result, entry.id);
    assert.ok(result.diagnostics[0].line >= 1 && result.diagnostics[0].column >= 1, entry.id);
    assert.equal(compiler.compile('pub fnc main(): int { return 42; }').ok, true, entry.id);
    patternDenials++;
    continue;
  }
  assert.ok(expectedPatterns.has(entry.id), entry.id);
  assert.equal(result.ok, true, entry.id + ' ' + JSON.stringify(result.diagnostics));
  assert.deepEqual(compiler.compile(source).wasm, result.wasm, entry.id);
  const module = await WebAssembly.compile(result.wasm);
  const output = {text: '', truncated: false};
  const {imports, bind} = guestImports(module, output);
  const instance = await WebAssembly.instantiate(module, imports);
  bind(instance);
  assert.equal(String(instance.exports.main()), String(entry.expected), entry.id);
  assert.equal(output.text, entry.stdout, entry.id);
  assert.equal(output.truncated, false, entry.id);
  patternRuns++;
}
assert.equal(patternRuns, expectedPatterns.size);
assert.equal(patternDenials, deniedPatterns.size);
console.log(`PASS: pattern baseline on candidate (${patternRuns} executed guests, ${patternDenials} denials)`);

const labs = JSON.parse(await readFile(new URL('./lab-cases.json', import.meta.url)));
for (const [key, expected] of Object.entries(labs)) {
  const source = await readFile(new URL('../examples/' + key + '.atto', import.meta.url), 'utf8');
  const result = compiler.compileProject([['main.atto', source]]);
  assert.ok(result.ok, key + ' ' + JSON.stringify(result.diagnostics));
  const guest = await WebAssembly.instantiate(result.wasm, {});
  assert.equal(guest.instance.exports.main(), BigInt(expected), key);
}
assert.equal(Object.keys(labs).length, 39);
console.log('PASS: all 39 labs executed as candidate projects');

const programs = JSON.parse(await readFile(new URL('./program-cases.json', import.meta.url)));
for (const [key, expected] of Object.entries(programs)) {
  const source = await readFile(new URL('../examples/' + key + '.atto', import.meta.url), 'utf8');
  const result = compiler.compileProject([['main.atto', source]]);
  assert.ok(result.ok, key + ' ' + JSON.stringify(result.diagnostics));
  assert.deepEqual(await executeProgram(result.wasm), {return: expected.return, stdout: expected.stdout}, key);
}
console.log('PASS: all ' + Object.keys(programs).length + ' algorithm programs executed as candidate projects');
