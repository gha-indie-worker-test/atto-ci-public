// Source-only contract integrity. This NEVER runs/validates a guest compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contract = JSON.parse(readFileSync(resolve(root,'contracts/mutex-async-lease-v1.json'),'utf8'));

test('mutex contract is target-only and every backend starts NOT_EXECUTED', () => {
  assert.equal(contract.schema, 'atto.conformance.mutex-async-lease.v1');
  assert.equal(contract.status, 'TARGET_SOURCE_ONLY_NOT_EXECUTED');
  assert.equal(Object.keys(contract.backend_evidence).length,10);
  for (const evidence of Object.values(contract.backend_evidence)) {
    assert.equal(evidence.status,'NOT_EXECUTED');
    assert.equal(evidence.guest_evidence_url,null);
  }
});

test('mutex fixture sources are present, unique and declare exact outcomes', () => {
  const seen = new Set();
  for (const c of contract.cases.filter(x => x.source)) {
    assert.equal(seen.has(c.source),false, 'duplicate fixture '+c.source);
    seen.add(c.source);
    const full = resolve(root,contract.fixtures_dir,c.source);
    assert.equal(existsSync(full),true,full);
    const src = readFileSync(full,'utf8');
    if (c.feature === 'value_struct') {
      assert.match(src, /define struct Point/, 'value struct must be declared');
      assert.match(src, /Point\(x=1, y=2\)/, 'struct call without new must remain valid');
      assert.doesNotMatch(src, /new Point\(/);
    } else if (c.feature === 'constructor_unimplemented') {
      assert.match(src,/\bnew\s+Mutex\s*</, 'canonical resource class construction is explicit');
      assert.doesNotMatch(src,/\block_async\s*\(/, 'unlowered constructor case must remain without scoped runtime');
    } else if (c.feature === 'constructor') {
      assert.match(src,/Mutex\s*</, 'constructor negative must name Mutex<T>');
      assert.match(src,/Mutex\s*<[^;]+\(/, 'constructor negative must invoke a bare class');
      assert.doesNotMatch(src,/\bnew\s+Mutex\s*</,
        'bare-constructor negative must not accidentally use canonical new');
    } else if (c.feature !== 'await') {
      assert.match(src,/Mutex<int>/, 'mutex fixture must reference typed Mutex');
      assert.match(src,/lock_async\(\)/, 'mutex fixture must acquire asynchronously');
      assert.match(src,/\busing\b/, 'mutex fixture must use scoped cleanup');
    } else {
      assert.match(src,/await\s+42\s*;/, 'ready-await case must not depend on a host Promise');
    }
    if(c.kind==='compile_negative'){
      assert.equal(c.guest_artifact,false);
      assert.match(src,new RegExp(c.expected_diagnostic));
    } else {
      assert.equal(typeof c.expected_exit,'number');
    }
  }
  assert.ok(contract.cases.some(x=>x.kind==='runtime_probe'));
});

test('ready await and guard-await prohibition are separate source contracts', () => {
  const get = id => contract.cases.find(x => x.id === id);
  assert.equal(get('ready-await-no-forced-yield').expected_runtime_suspensions, 0);
  assert.equal(get('reject-guard-ready-await').expected_diagnostic, 'E_GUARD_SUSPEND');
  assert.equal(get('reject-guard-ready-await').guest_artifact, false);
  assert.ok(contract.cases.some(x => x.id === 'legacy-async-2-abi-rejection'));
});

test('two sequential acquisitions and overflowing guard are explicit unexecuted target cases', () => {
  const get = id => contract.cases.find(x => x.id === id);
  assert.equal(get('two-sequential-ready').expected_exit,2);
  assert.equal(get('two-sequential-ready').expected_sequential_acquisitions,2);
  assert.equal(get('two-sequential-ready').expected_releases,2);
  assert.equal(get('reject-guard-overflow').expected_diagnostic,'E_OVERFLOW');
  assert.equal(get('reject-guard-overflow').guest_artifact,false);
  assert.ok(contract.cases.length >= 25);
  assert.equal(contract.backend_evidence['atto-source.rs'].status,'NOT_EXECUTED',
    'source-only fixtures never promote actual compiler/guest parity');
});

test('Mutex is an opaque resource class with explicit new, unlike value structs', () => {
  assert.equal(contract.constructor_contract.class_kind,'opaque_sealed_nominal_resource_class');
  assert.equal(contract.constructor_contract.canonical,'new Mutex<T>(value)');
  assert.equal(contract.constructor_contract.bare_call_rejected.diagnostic,'E_NEW_REQUIRED');
  const negative=contract.cases.find(x=>x.id==='reject-bare-mutex-class-call');
  assert.equal(negative.expected_diagnostic,'E_NEW_REQUIRED');
  assert.equal(negative.guest_artifact,false);
  for (const id of [
    'reject-bare-mutex-class-call',
    'reject-bare-mutex-without-lock-call',
    'reject-bare-nested-generic-mutex',
  ]) {
    const entry=contract.cases.find(x=>x.id===id);
    assert.equal(entry.expected_diagnostic,'E_NEW_REQUIRED');
    assert.equal(entry.guest_artifact,false);
  }
  assert.equal(contract.constructor_contract.nested_bare_mutex_constructor_rejected,true);
  assert.equal(contract.constructor_contract.unlowered_canonical_constructor.diagnostic,
               'E_LOCK_UNSUPPORTED');
  for(const id of [
    'reject-canonical-unimplemented-mutex',
    'reject-canonical-nested-unimplemented-mutex'
  ]) {
    const entry=contract.cases.find(x=>x.id===id);
    assert.equal(entry.expected_diagnostic,'E_LOCK_UNSUPPORTED');
    assert.equal(entry.guest_artifact,false);
  }
  const value=contract.cases.find(x=>x.id==='allow-bare-value-struct-constructor');
  assert.equal(value.expected_exit,3);
  for(const evidence of Object.values(contract.backend_evidence))
    assert.equal(evidence.status,'NOT_EXECUTED');
});

test('same-frame mutex reacquisition requires observable settlement, not output alone', () => {
  const guest = contract.cases.find(x => x.id === 'same-frame-reacquire');
  assert.equal(guest.expected_exit, 42);
  assert.equal(guest.expected_stdout, '41\n42\n');
  assert.equal(guest.expected_runtime_suspensions, 0);
  assert.equal(guest.expected_sequential_acquisitions, 2);
  assert.equal(guest.expected_releases, 2);
  const source = readFileSync(resolve(root, contract.fixtures_dir, guest.source), 'utf8');
  assert.equal([...source.matchAll(/\busing\s+(?:await\s+)?counter\.lock_async\(\)/g)].length, 2);
  const probe = contract.cases.find(x => x.id === 'immediate-release-before-reacquire');
  assert.equal(probe.evidence_required, true);
  assert.deepEqual(probe.required_order, ['FIRST_ACQUIRE','FIRST_RELEASE','SECOND_ACQUIRE','SECOND_RELEASE','GUEST_COMPLETE']);
  assert.ok(probe.fail_if.includes('SCHEDULER_TICK_BETWEEN_LEASES'));
  assert.ok(probe.fail_if.includes('STALE_RELEASE_ACCEPTED'));
});
