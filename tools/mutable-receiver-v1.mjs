import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const target=process.argv[2];
assert.ok(['js','wasm'].includes(target));
const js=target==='js'?await import('../../source.js/src/program-v2.mjs'):null;
const fixture=name=>fs.readFileSync(new URL('../fixtures/mutable-receiver-v1/'+name+'.atto',import.meta.url),'utf8');
const base=fixture('updates');
const variants=[
  ['overflow',base.replace('35','9223372036854775806'),'overflow'],
  ['limit',base.replace('  c.bump(4);','  c.bump(4);\n'.repeat(16)),/update/i],
  ['boundary',base.replace('  c.bump(4);','  c.bump(4);\n'.repeat(15)),98n],
  ['renamed',base.replaceAll('Counter','Meter').replaceAll('value','total')
    .replaceAll('bump','debit').replaceAll('extra','amount').replaceAll('read','balance')
    .replace('35','91').replace('+','-').replace('(4)','(17)'),71n],
  ['extra-argument',base.replace('bump(3)','bump(3,2)'),/E_RECEIVER_ARITY/],
  ['wrong-field',base.replace('return self.value','return self.missing'),/expected.*value/i],
  ['wrong-type',base.replace('new Counter','new Other'),/expected.*Counter/i]
];
for(const [name,source,expected] of [
  ['updates',fixture('updates'),42n],['chain',fixture('chain'),51n],
  ['arity',fixture('arity'),/E_RECEIVER_ARITY/],
  ['immutable',fixture('immutable'),/E_RECEIVER_MUT/],
  ['hidden',fixture('hidden'),/E_RECEIVER_PRIVATE/],...variants
]){
  if(js){
    if(expected instanceof RegExp) assert.throws(()=>js.compileProgramV2(source),expected);
    else {
      const code=js.compileProgramV2(source);
      const ir=JSON.parse(JSON.stringify(js.compileToProgramIRV2(source)));
      assert.equal(js.compileProgramIRV2(ir),code);
      const {main}=await import('data:text/javascript,'+encodeURIComponent(code));
      if(expected==='overflow') assert.throws(main,{name:'ArithmeticOverflowError'});
      else assert.equal(main(),expected);
    }
  }else{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'receiver-'));
    try {
      const input=path.join(dir,'test.atto'),output=path.join(dir,'test.wasm');
      fs.writeFileSync(input,source);
      const result=spawnSync(process.argv[3],[input,'-o',output],{encoding:'utf8',timeout:10000});
      assert.ifError(result.error);
      if(expected instanceof RegExp){
        assert.equal(result.status,1,result.stderr);
        assert.equal(result.stdout,'');
        assert.equal(fs.existsSync(output),false);
        assert.match(result.stderr,expected);
      }else{
        assert.equal(result.status,0,result.stderr);
        const mod=new WebAssembly.Module(fs.readFileSync(output));
        assert.deepEqual(WebAssembly.Module.imports(mod),[]);
        const {main,panic_code}=new WebAssembly.Instance(mod,{}).exports;
        if(expected==='overflow') {
          assert.throws(main,WebAssembly.RuntimeError);
          assert.equal(panic_code.value,1);
        }
        else assert.equal(main(),expected);
      }
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  }
  console.log('PASS',target,name);
}
