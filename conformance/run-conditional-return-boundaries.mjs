#!/usr/bin/env node
// Execute common source on actual compiler adapters, never a host reference
// implementation. Missing compiler, nonzero execution, wrong value, unexpected
// import and any error other than a source diagnostic fail closed.
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {selectorCases} from './conditional-return-selector-corpus.mjs';
const [kind,arg,...rest]=process.argv.slice(2);
const selectors = rest.length===1 && rest[0]==='--selectors';
assert.ok(['js','rust_wasm'].includes(kind)&&arg&&(!rest.length||selectors),
  'usage: node conformance/run-conditional-return-boundaries.mjs js <program-v2.mjs> | rust_wasm <attoc> [--selectors]');
const compiler=resolve(arg);
assert.ok((await lstat(compiler)).isFile(),'compiler must exist');
const cases=selectors ? selectorCases() : JSON.parse(await readFile(new URL('./conditional-return-boundaries-v1.json',import.meta.url),'utf8')).cases;
assert.equal(cases.length,selectors ? 318 : 20);
assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
const js=kind==='js'?await import(pathToFileURL(compiler)):null;
const tmp=await mkdtemp(join(tmpdir(),'atto-boundary-'));
try{
  for(const c of cases){
    let guest;
    if(kind==='js'){
      let esm;
      try{esm=js.compileProgramV2(c.source);}
      catch(e){
        if(c.expect==='reject'){assert.match(String(e),/error:/);console.log('REJECT '+c.id);continue;}
        throw e;
      }
      assert.equal(c.expect,'accept',c.id+' emitted an unexpected ESM module');
      guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));
    }else{
      const file=join(tmp,c.id+'.atto'),out=join(tmp,c.id+'.wasm');
      await writeFile(file,c.source);
      const run=spawnSync(compiler,[file,'-o',out],{encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
      assert.ifError(run.error);
      assert.equal(run.signal,null);
      if(c.expect==='reject'){
        assert.notEqual(run.status,0,c.id);
        assert.match(run.stderr,/E_[A-Z_]+/,c.id+' must fail with compiler diagnostic');
        await assert.rejects(()=>lstat(out),e=>e.code==='ENOENT');
        console.log('REJECT '+c.id);continue;
      }
      assert.equal(run.status,0,c.id+' '+run.stderr);
      const bytes=await readFile(out);
      assert.ok(WebAssembly.validate(bytes));
      const {instance}=await WebAssembly.instantiate(bytes,{atto:{}});
      if(instance.exports.panic_code)assert.equal(instance.exports.panic_code.value,0);
      guest=instance.exports;
    }
    assert.equal(typeof guest.main,'function');
    assert.equal(guest.main(),BigInt(c.expectedReturn),c.id);
    if(kind==='rust_wasm'&&guest.panic_code)assert.equal(guest.panic_code.value,0);
    console.log('PASS '+c.id);
  }
}finally{await rm(tmp,{recursive:true,force:true});}
console.log('PASS '+kind+': '+cases.filter(c=>c.expect==='accept').length+' actual guest executions, '+cases.filter(c=>c.expect==='reject').length+' diagnostic rejections');
