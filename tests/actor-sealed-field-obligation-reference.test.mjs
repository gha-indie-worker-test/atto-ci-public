import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const contract = JSON.parse(readFileSync(new URL('../contracts/actor-sealed-field-obligation-reference-v1.json', import.meta.url), 'utf8'));
const targets = ['java','llvm','rs','forge','net','wasm','cranelift','js','hdl'];
function eligible(x) {
  const r = x.requirement;
  return x.requiredIdentity.length === 3 && x.storageIdentity.length === 3
    && x.requiredIdentity.every((v,i) => typeof v === 'string' && v.length > 0 && v === x.storageIdentity[i])
    && x.actorContract === true && x.sealedAttachment === true
    && x.borrowed === false && x.generic === false
    && typeof x.mutableReferent === 'boolean' && !(r.binding === 'let' && x.mutableReferent)
    && x.duplicateRequirement === false && x.methodCollision === false
    && ['int','bool'].includes(r.type) && ['let','val'].includes(r.binding);
}
function oracle(x) {
  const r = x.requirement;
  const matches = x.slots.filter(s => s.name === r.name);
  return eligible(x) && matches.length === 1 && matches[0].type === r.type
    && matches[0].binding === r.binding && matches[0].initialized === true;
}
function scan(x) {
  const r = x.requirement;
  let count = 0, valid = false;
  for (const s of x.slots) {
    if (s.name !== r.name) continue;
    count = Math.min(2, count + 1);
    valid ||= s.type === r.type && s.binding === r.binding && s.initialized === true;
  }
  return eligible(x) && count === 1 && valid;
}
test('reference cases never attest a backend or confer runtime/structural authority', () => {
  assert.equal(contract.status,'CANDIDATE_REFERENCE_ONLY');
  assert.deepEqual(Object.keys(contract.backendStatus).sort(), [...targets].sort());
  assert.ok(Object.values(contract.backendStatus).every(x => x === 'NOT_EXECUTED'));
  assert.equal(contract.cases.length,24);
  assert.equal(new Set(contract.cases.map(c => c.id)).size,24);
  for (const c of contract.cases) {
    assert.equal(c.expected.structuralExposure,false,c.id);
    assert.equal(c.expected.runtimeLoanAuthority,'NOT_ESTABLISHED',c.id);
  }
});
test('independent cardinality and saturated-scan reference agree with all declared outcomes', () => {
  let accepted = 0;
  for (const c of contract.cases) {
    assert.equal(typeof c.expected.staticMetadataAdmission,'boolean',c.id);
    assert.equal(oracle(c.input),c.expected.staticMetadataAdmission,c.id);
    assert.equal(scan(c.input),c.expected.staticMetadataAdmission,c.id);
    if (c.expected.staticMetadataAdmission) accepted++;
  }
  assert.equal(accepted,4);
});
