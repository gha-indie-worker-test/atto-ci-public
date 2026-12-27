import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('../contracts/trailing-effects-progress-v1.json',import.meta.url),'utf8'));
test('target registry has complete unique case and backend coverage',()=>{
  assert.equal(registry.cases.length,45);
  assert.equal(new Set(registry.cases.map(c=>c.id)).size,45);
  assert.equal(new Set(registry.backend_profiles).size,14);
  for(const c of registry.cases){
    assert.ok(['accept','reject','runtime','accept_when_proven','reject_certification'].includes(c.expected));
    assert.ok(c.scenario.length>0);
    assert.deepEqual(Object.keys(c.backend_results).sort(),[...registry.backend_profiles].sort());
    assert.equal(c.status,'NOT_EXECUTED');
    assert.ok(Object.values(c.backend_results).every(x=>x==='NOT_EXECUTED'));
  }
});
test('paired control cases and evidence boundaries stay present',()=>{
  const cases=new Map(registry.cases.map(c=>[c.id,c.expected]));
  for(const [id,expected] of [['ANNOT-01','accept'],['ANNOT-02','reject'],['ANNOT-03','accept'],['ANNOT-05','reject'],['ANNOT-06','reject'],['FLOW-01','accept'],['FLOW-02','reject'],['FLOW-03','reject'],['FLOW-04','accept'],['FLOW-05','reject'],['FLOW-06','accept_when_proven'],['FLOW-07','reject'],['PROTOCOL-03','reject_certification'],['PROTOCOL-04','accept_when_proven']]) assert.equal(cases.get(id),expected);
  assert.equal(registry.evidence_policy.host_model_is_guest_evidence,false);
  assert.equal(registry.evidence_policy.parser_failure_is_semantic_rejection,false);
  assert.equal(registry.evidence_policy.zero_step_ci,'NOT_EXECUTED');
  assert.equal(registry.evidence_policy.unresolved_grammar_is_not_pass,true);
});
