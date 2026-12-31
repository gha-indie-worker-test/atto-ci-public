// Two independent frontends receive identical bytes. No shared IR or tables.
import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,attoc]=process.argv.slice(2);
assert(js&&attoc,'usage: node tests/regex-independent-guests.mjs PATH_TO_JS PATH_TO_RUST_ATTOC');
const {compileProgramV2}=await import(pathToFileURL(resolve(js,'src/program-v2.mjs')));
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const fixture=read('../fixtures/regex-bang/mixed-array.atto');
const examples=JSON.parse(read('../contracts/regex-bang-patterns-v1.json')).cases.find(c=>c.id==='regex-bang-full').examples;
assert.equal(examples.length,14);
const tmp=mkdtempSync(join(tmpdir(),'atto-independent-'));
let programs=0,comparisons=0,rejected=0;
async function check(source,cases,diagnostics){
  const input=join(tmp,++programs+'.atto'),out=input+'.wasm';
  writeFileSync(input,source);
  const r=spawnSync(resolve(attoc),[input,'-o',out],{timeout:15000,encoding:'utf8'});
  if(diagnostics){
    assert.throws(()=>compileProgramV2(source),diagnostics[0]);
    assert.equal(r.status,1,source+r.stderr);
    assert.match(r.stderr,diagnostics[1]);
    assert(!existsSync(out));
    rejected++;
    return;
  }
  assert.equal(r.status,0,source+r.stderr);
  const mod=new WebAssembly.Module(readFileSync(out));
  assert.deepEqual(WebAssembly.Module.imports(mod),[]);
  assert.deepEqual(WebAssembly.Module.exports(mod),[{name:'classify',kind:'function'}]);
  const wasm=new WebAssembly.Instance(mod).exports.classify;
  const esm=(await import('data:text/javascript,'+encodeURIComponent(compileProgramV2(source)))).classify;
  for(const [args,want] of cases){
    assert.equal(esm(...args),want,source+' '+args);
    assert.equal(wasm(...args),want,source+' '+args);
    comparisons++;
  }
}
try{
  for(const {source,input,expected} of examples){
    assert.equal(typeof expected,'boolean');
    const guest='const Regex rx = Regex('+JSON.stringify(source)+'); define pub fnc classify(): int { return match<int> '+
      JSON.stringify(input)+' over regex! rx -> 1, _ -> 0 end; }';
    await check(guest,[[[],expected?1n:0n]]);
  }
  // Exercise two layers of escaping, scalar boundaries, and dot newlines.
  for(const [pattern,input,want] of [
    ['\\d+','123',1n],['\\d+','１２３',0n],['\\.','.',1n],['\\.','x',0n],
    ['.','\r',0n],['.','\n',0n],['.','😀',1n],['.','\u{10ffff}',1n],
    ['[\ud7ff-\ue000]','\ud7ff',1n],['[\ud7ff-\ue000]','\ue000',1n],
    ['(a*)+','aaa',1n],['é','e\u0301',0n]
  ]){
    const source='const Regex rx = Regex('+JSON.stringify(pattern)+'); define pub fnc classify(): int { return match<int> '+
      JSON.stringify(input)+' over regex! rx -> 1, _ -> 0 end; }';
    await check(source,[[[],want]]);
  }
  const ns=[-(1n<<63n),...Array.from({length:501},(_,i)=>BigInt(i-250)),(1n<<63n)-1n];
  await check(fixture,ns.map(n=>[[n],n<0n?7n:42n]));
  const ordered=fixture.replace('-[0-9]+','[0-9]{2}').replace('match<int> s','match<int> first s')
    .replace('ps[2] -> 42,\n    p -> 7','p -> 7,\n    ps[2] -> 42');
  await check(ordered,ns.map(n=>[[n],n<0n?0n:n>=10n&&n<=99n?7n:42n]));
  await check(fixture.replace('[0-9]+','1*').replace('-[0-9]+','2'),
    [[[12n],0n],[[11n],42n],[[2n],7n]]);
  await check(fixture.replace('[0-9]+','10203').replace('-[0-9]+','-9223372036854775808'),
    [[[10203n],42n],[[10204n],0n],[[-(1n<<63n)],7n],[[-(1n<<63n)+1n],0n]]);
  for(const [source,a,b] of [
    [fixture.replace('");','", "i");'),/expected \), found ,/,/E_REGEX_SYNTAX/],
    [fixture.replace('[0-9]+','(?m)a'),/E_REGEX_COMPILE/,/E_REGEX_UNSUPPORTED/],
    [fixture.replace('[0-9]+','^a'),/E_REGEX_COMPILE/,/E_REGEX_SYNTAX/],
    ...['a**','a+++','a???','a{1}*','a}'].map(p=>[fixture.replace('[0-9]+',p),/E_REGEX_COMPILE/,/E_REGEX_SYNTAX/]),
    [fixture.replace('regex! digits','regex!digits'),/E_REGEX_SEPARATOR/,/E_BANG_KEYWORD_WHITESPACE/],
    [fixture.replace('regex! digits','regex! p'),/E_REGEX_OPERAND/,/E_REGEX_OPERAND/],
    [fixture.replace('ps[2]','ps[3]'),/Pattern index out of bounds/,/E_PATTERN_INDEX/],
    [ordered.replace('first s','s'),/E_REGEX_OVERLAP/,/E_REGEX_OVERLAP/],
    [ordered.replace('p -> 7,\n    ps[2] -> 42','ps[2] -> 42,\n    p -> 7'),/E_REGEX_UNREACHABLE/,/E_REGEX_UNREACHABLE/],
    [fixture.replace('[0-9]+','(?=a)'),/E_REGEX_COMPILE/,/E_REGEX_UNSUPPORTED/],
    [fixture.replace('[0-9]+','[ab]*a[ab]{10}'),/E_REGEX_PROOF_BUDGET/,/E_REGEX_(PROOF_)?BUDGET/]
  ])await check(source,null,[a,b]);
  assert.equal(comparisons,1039);
  assert.equal(rejected,15);
  console.log({programs,comparisons,rejected});
}finally{rmSync(tmp,{recursive:true,force:true});}
