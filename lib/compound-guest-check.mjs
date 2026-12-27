import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {compoundScaleBoundaryCases as rows} from './compound-scale-boundary-corpus.mjs';
import {compoundDimensionCases} from './compound-dimension-corpus.mjs';
const boundaryRows=rows;
const allRows=[...compoundDimensionCases,...boundaryRows];
const hash=x=>createHash('sha256').update(x).digest('hex');
const backend=process.argv[2];
assert.ok(['js','rust-wasm'].includes(backend));
assert.equal(process.argv.length,4,'usage: node lib/compound-guest-check.mjs js|rust-wasm /absolute/compiler/path');
assert.equal(allRows.length,84);
assert.equal(new Set(allRows.map(r=>r.source)).size,84);
const compilerPath=resolve(process.argv[3]);
const compiler=backend==='js'?(await import(pathToFileURL(compilerPath).href)).compileProgramV2:null;
const temp=mkdtempSync(join(tmpdir(),'atto-dim-'));
const results=[];
const categories={divisionByZero:{code:'division_by_zero',abi:65538,panic:2},integerOverflow:{code:'integer_overflow',abi:65537,panic:1}};
try {
 for(const row of allRows){
  let stage='compile',actual=null,artifact=null,detail=null;
  try{
   if(backend==='js'){
    let code;
    try{code=compiler(row.text)}catch(e){const match=String(e.message).match(/\b(E_[A-Z0-9_]+):/);if(!match)throw e;actual={kind:'diagnostic',category:match[1]};}
    if(!actual){
     assert.equal(typeof code,'string');artifact=hash(code);
     stage='instantiate';
     const guest=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
     assert.equal(typeof guest.main,'function');
     stage='execute';
     try{const v=guest.main();assert.equal(typeof v,'bigint');actual={kind:'value',decimal:String(v)}}
     catch(e){const hit=Object.entries(categories).find(([,c])=>e.code===c.code&&e.abiCode===c.abi);if(!hit)throw e;actual={kind:'arithmeticFailure',category:hit[0]}}
    }
   }else{
    const input=join(temp,row.source),output=input+'.wasm';writeFileSync(input,row.text);
    const c=spawnSync(compilerPath,[input,'-o',output],{encoding:'utf8',timeout:30000,maxBuffer:1048576});
    assert.equal(c.error,undefined);assert.equal(c.signal,null);
    if(c.status!==0){assert.equal(c.status,1);assert.equal(existsSync(output),false);const match=c.stderr.match(/\b(E_[A-Z0-9_]+):/);assert.ok(match,c.stderr);actual={kind:'diagnostic',category:match[1]};}
    else{
     const bytes=readFileSync(output);artifact=hash(bytes);assert.ok(WebAssembly.validate(bytes));
     stage='instantiate';
     const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
     const guest=new WebAssembly.Instance(mod,{});assert.equal(typeof guest.exports.main,'function');
     stage='execute';
     try{const v=guest.exports.main();assert.equal(typeof v,'bigint');assert.equal(guest.exports.panic_code.value,0);actual={kind:'value',decimal:String(v)}}
     catch(e){if(!(e instanceof WebAssembly.RuntimeError))throw e;const hit=Object.entries(categories).find(([,c])=>guest.exports.panic_code.value===c.panic);if(!hit)throw e;actual={kind:'arithmeticFailure',category:hit[0]}}
    }
   }
   assert.deepEqual(actual,row.expected);
  }catch(e){detail=String(e).slice(0,1500)}
  const result={backend,fixture:row.source,source_sha256:hash(row.text),artifact_sha256:artifact,expected:row.expected,actual,stage,pass:detail===null,detail};results.push(result);console.log('CASE '+JSON.stringify(result));
 }
}finally{rmSync(temp,{recursive:true,force:true})}
const pass=results.filter(r=>r.pass).length;
console.log('COMPOUND_GUEST_RESULT '+JSON.stringify({backend,total:results.length,pass,failed:results.length-pass,guest_values:results.filter(r=>r.pass&&r.actual.kind==='value').length,guest_traps:results.filter(r=>r.pass&&r.actual.kind==='arithmeticFailure').length,compiler_denials:results.filter(r=>r.pass&&r.actual.kind==='diagnostic').length}));
assert.equal(pass,allRows.length);
