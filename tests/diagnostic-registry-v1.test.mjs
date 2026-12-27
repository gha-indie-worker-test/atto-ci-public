import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {validateRegistry,lookupDiagnostic} from '../src/diagnostic-registry-v1.mjs';
const bytes=readFileSync(new URL('../contracts/diagnostic-registry-v1.json',import.meta.url));
const registry=JSON.parse(bytes);
test('offline registry bytes match the proposed spec Git blob',()=>{
  const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(blob,'357476343e5cabaef04a254c5506fa6c2077e3e4');
  assert.equal(validateRegistry(registry).size,11);
});
test('registry separates compiler rejection and runtime or infrastructure failure',()=>{
  assert.equal(lookupDiagnostic('ATTO-E-NAME-UNRESOLVED').sourceRejection,true);
  for(const code of ['ATTO-E-INTERNAL','ATTO-E-IO','ATTO-E-CAPABILITY-UNSUPPORTED','ATTO-R-ACTOR-PANIC','ATTO-R-IO'])
    assert.equal(lookupDiagnostic(code).sourceRejection,false);
  assert.equal(lookupDiagnostic('ATTO-E-NOT-REGISTERED'),undefined);
  assert.throws(()=>{lookupDiagnostic('ATTO-E-INTERNAL').sourceRejection=true;});
});
test('registry rejects collisions, cross-domain and incorrect rejection classification',()=>{
  const e=registry.codes[0];
  for(const bad of [
    {...registry,schema:'atto.diagnostic-registry.v2'},
    {...registry,codes:[e,e]},
    {...registry,codes:[{...e,domain:'runtime'}]},
    {...registry,codes:[{...e,phase:'internal'}]},
    {...registry,codes:[{...e,sourceRejection:false}]},
    {...registry,codes:[{...e,extra:true}]},
    {...registry,codes:[{...e,code:'ATTO-E-unknown'}]}
  ])assert.throws(()=>validateRegistry(bad));
});
