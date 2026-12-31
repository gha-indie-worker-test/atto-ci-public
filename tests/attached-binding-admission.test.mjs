import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateAttachedContract} from '../bin/attached-binding-admission.mjs';
const contract=JSON.parse(readFileSync(new URL('../contracts/attached-binding-attoc-v1.json',import.meta.url),'utf8'));
test('complete attached corpus admits',()=>assert.doesNotThrow(()=>validateAttachedContract(contract)));
test('reject partial duplicate malformed and mixed oracle cases',()=>{
  for(const mutate of [
    c=>c.required_cases.pop(),
    c=>c.required_cases[0]=c.required_cases[1],
    c=>c.required_cases[0].path='../fixed-read.atto',
    c=>c.required_cases[0].source_blob='unbound',
    c=>c.required_cases[0].expected_error='E_TYPE',
    c=>c.required_cases[0].expected_exit=1.5,
    c=>c.required_cases[0].kind='skip',
    c=>c.candidate_head='main',
    c=>c.required_cases[0].expected_exit=0,
    c=>c.required_cases[2].expected_error='E_TYPE',
    c=>{delete c.required_cases[0].expected_exit;c.required_cases[0].kind='fail';c.required_cases[0].expected_error='E_TYPE';},
    c=>c.required_cases[0].source_blob=[c.required_cases[0].source_blob],
    c=>c.candidate_head=[c.candidate_head],
  ]){const bad=JSON.parse(JSON.stringify(contract));mutate(bad);assert.throws(()=>validateAttachedContract(bad));}
});
