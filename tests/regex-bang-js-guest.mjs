// Run with a trusted local JS backend checkout. No cross-repository fetches.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=process.argv[2];
if(!root)throw Error('usage: node tests/regex-bang-js-guest.mjs PATH_TO_ATTO_SOURCE_JS');
const {compileProgramV2,compileToProgramIRV2,compileProgramIRV2}=
  await import(pathToFileURL(resolve(root,'src/program-v2.mjs')));
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const registry=JSON.parse(read('../contracts/regex-bang-patterns-v1.json'));
const cases=registry.cases.find(c=>c.id==='regex-bang-full').examples;
assert.equal(cases.length,14);
async function run(source){
  const esm=compileProgramV2(source);
  assert.equal(esm,compileProgramIRV2(JSON.parse(JSON.stringify(compileToProgramIRV2(source)))));
  return import('data:text/javascript,'+encodeURIComponent(esm));
}
for(const {source,input,expected} of cases){
  assert.equal(typeof expected,'boolean');
  const guest='const Regex rx = Regex('+JSON.stringify(source)+'); '+
    'define pub fnc classify(): int { return match<int> '+JSON.stringify(input)+
    ' over regex! rx -> 1, _ -> 0 end; }';
  assert.equal((await run(guest)).classify(),expected?1n:0n,guest);
}
const fixture=read('../fixtures/regex-bang/mixed-array.atto');
const m=await run(fixture);
for(const n of [-(1n<<63n),-1n,0n,1n,(1n<<63n)-1n])
  assert.equal(m.classify(n),n<0n?7n:42n);
for(const [needle,replacement,reason] of [
  ['regex! digits','regex!digits',/E_REGEX_SEPARATOR/],
  ['regex! digits','regex! p',/E_REGEX_OPERAND/],
  ['ps[2]','ps[3]',/Pattern index out of bounds/],
  ['-[0-9]+','[0-9]{3}',/E_REGEX_OVERLAP.*"000"/],
  ['[0-9]+','(?=a)',/E_REGEX_COMPILE/]
]){
  const invalid=fixture.replace(needle,replacement);
  assert.notEqual(invalid,fixture);
  assert.throws(()=>compileProgramV2(invalid),reason);
}
console.log('JS program-v2: 14 full-string cases, 5 signed boundaries, 5 compiler rejections passed');
