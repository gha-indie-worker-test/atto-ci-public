import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const load = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const contract = load('../contracts/cooperative-deadlock-v1.json');
const mutex = load('../contracts/mutex-async-lease-v1.json');

test('cooperative deadlock cases link to executable guest fixtures and the contention probe', () => {
  assert.equal(contract.schema, 'atto.conformance.cooperative-deadlock.v1');
  assert.equal(contract.status, 'TARGET_GUEST_NOT_EXECUTED');
  for (const id of contract.compile_cases['mutex-async-lease-v1.json']) {
    const entry = mutex.cases.find(entry => entry.id === id);
    assert.equal(entry?.kind, 'compile_negative', id);
    assert.equal(entry.guest_artifact, false);
    const source = readFileSync(new URL(`../${mutex.fixtures_dir}/${entry.source}`, import.meta.url),
      'utf8');
    assert.ok(source.includes(entry.expected_diagnostic), id);
  }
  const serial = contract.compile_cases['typed-actor-reply'];
  assert.equal(serial.kind, 'compile_negative_probe');
  assert.equal(serial.guest_artifact, false);
  assert.deepEqual(contract.runtime_probes.find(probe => probe.id === 'nonparking-lock-contention')
    .required_order, mutex.cases.find(entry => entry.id === 'contention-nonparking').required_order);
  assert.deepEqual(contract.backend_guest_evidence, {
    'atto-source.llvm': 'NOT_EXECUTED',
    'atto-source.cranelift': 'NOT_EXECUTED',
    'atto-source.net': 'NOT_EXECUTED',
  });
});

// Reference transitions for the mandatory single-producer slice. This
// consumes already-authenticated logical IDs and abstracts runtime arbitration.
function replay({ id, steps, capacity = 8 }) {
  const waits = new Map();
  const epochs = new Map();

  function witness(waiter, producer) {
    const path = [waiter];
    for (let current = producer; current !== undefined; current = waits.get(current)?.producer) {
      path.push(current);
      if (current === waiter) return path;
      assert.ok(path.length <= waits.size + 2, 'a prior edge formed a cycle');
    }
    return undefined;
  }

  function transition(step) {
    const { op, waiter, epoch, producer } = step;
    const current = waits.get(waiter);
    switch (op) {
      case 'yield':
        assert.ok(!current, 'a parked logical execution cannot cooperate');
        return { status: 'runnable' };
      case 'settle':
        if (current?.epoch !== epoch) return { status: 'stale' };
        waits.delete(waiter);
        return { status: step.outcome };
      case 'wait':
        if (current || epoch <= (epochs.get(waiter) ?? 0)) return { status: 'stale' };
        epochs.set(waiter, epoch);
        if (step.ready) return { status: 'ready' };
        if (waits.size === capacity) return { status: 'capacity' };
        break;
      case 'retarget':
        if (current?.epoch !== epoch) return { status: 'stale' };
        waits.delete(waiter);
        break;
      default:
        assert.fail(`unknown operation: ${op}`);
    }
    const mandatoryProducer = step.alternative ? undefined : producer;
    const cycle = witness(waiter, mandatoryProducer);
    if (cycle) return { status: 'deadlock', witness: cycle };
    waits.set(waiter, { epoch, producer: mandatoryProducer });
    return { status: 'pending' };
  }

  for (const step of steps) {
    const result = transition(step);
    assert.equal(result.status, step.expect, `${id} ${step.op} ${step.waiter}`);
    assert.deepEqual(result.witness, step.witness);
    assert.ok(waits.size <= capacity);
  }
  assert.equal(waits.size, 0, 'pending wait leaked at the end of the scenario');
}

for (const scenario of contract.model_scenarios)
  test(`cooperative deadlock reference: ${scenario.id}`, () => replay(scenario));

test('exhaustive four-execution mandatory wait admission and handoff', () => {
  // -2 = runnable, -1 = pending with an independent completion alternative.
  // 0..3 = mandatory producer. The closure oracle is independent of the
  // linked-list witness walk in replay(). No scheduler fairness is assumed.
  const ids = ['a', 'b', 'c', 'd'];
  const n = ids.length;
  function cyclic(graph) {
    const reach = graph.map(p => ids.map((_, j) => p === j));
    for (let k = 0; k < n; k++)
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          reach[i][j] ||= reach[i][k] && reach[k][j];
    return reach.some((row, i) => row[i]);
  }
  const choices = [-2, -1, 0, 1, 2, 3];
  let cases = 0, rejected = 0, retargets = 0;
  for (let mask = 0; mask < choices.length ** n; mask++) {
    let value = mask;
    const graph = ids.map(() => {
      const p = choices[value % choices.length];
      value = Math.floor(value / choices.length);
      return p;
    });
    if (cyclic(graph)) continue;
    const prefix = graph.flatMap((p, i) => p === -2 ? [] : [{
      op: 'wait', waiter: ids[i], epoch: 1, producer: ids[p === -1 ? i : p],
      alternative: p === -1, expect: 'pending',
    }]);
    for (let i = 0; i < n; i++) {
      for (const p of choices.slice(1)) {
        const candidate = graph.slice();
        candidate[i] = p;
        const deadlock = cyclic(candidate);
        const retarget = graph[i] !== -2;
        let witness;
        if (deadlock) {
          witness = [ids[i]];
          let current = p;
          for (let hops = 0; hops <= n; hops++) {
            witness.push(ids[current]);
            if (current === i) break;
            current = candidate[current];
          }
          assert.equal(witness.at(-1), ids[i]);
          rejected++;
        }
        const steps = [...prefix, {
          op: retarget ? 'retarget' : 'wait', waiter: ids[i], epoch: 1,
          producer: ids[p === -1 ? i : p], alternative: p === -1,
          expect: deadlock ? 'deadlock' : 'pending', witness,
        }];
        if (deadlock) {
          // Failed admission or handoff must leave no old edge. A stale
          // completion cannot settle a replacement with a newer epoch.
          steps.push({ op: 'wait', waiter: ids[i], epoch: 2,
            alternative: true, expect: 'pending' });
          steps.push({ op: 'settle', waiter: ids[i], epoch: 1,
            outcome: 'cancelled', expect: 'stale' });
        }
        for (let j = 0; j < n; j++) {
          if (j !== i && graph[j] === -2) continue;
          steps.push({ op: 'settle', waiter: ids[j],
            epoch: j === i && deadlock ? 2 : 1,
            outcome: 'cancelled', expect: 'cancelled' });
        }
        replay({ id: JSON.stringify({ graph, i, p }), steps });
        cases++;
        if (retarget) retargets++;
      }
    }
  }
  assert.equal(cases, 8640);
  assert.ok(rejected > 0 && retargets > 0);
});

function validateScoped(contract, assert) {
  const probe=contract.scoped_backend_probes['atto-source.llvm'];
  assert(probe.id==='closed-channel-join-cycle');
  const r=probe.receipt;
  assert(r.status==='PASS_SCOPED_COMPILED_GUEST');
  for(const k of ['tested_head','tested_tree','merged_commit','merged_tree'])assert(/^[0-9a-f]{40}$/.test(r[k]));
  assert(r.tested_tree===r.merged_tree);
  assert(r.tests.includes(probe.test)&&r.tests.includes('native_source_continuation_aot'));
  assert(r.optimizations.join(',')==='O0,O2');
  assert(r.carrier_modes.join(',')==='caller-driven,two-carrier');
  assert(r.controls.length===3&&r.runtime_sanitizers.length===2);
  assert(/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/[0-9]+\/job\/[0-9]+$/.test(r.run_job));
  assert(contract.status==='TARGET_GUEST_NOT_EXECUTED');
  assert(Object.values(contract.backend_guest_evidence).every(x=>x==='NOT_EXECUTED'));
  assert(r.remaining.includes('other backends remain unqualified'));
}

test('scoped LLVM compiled guest receipt cannot promote full backend evidence', () => {
  validateScoped(contract, assert.ok);
  for (const mutate of [
    x => x.status = 'PASS',
    x => x.backend_guest_evidence['atto-source.llvm'] = 'PASS',
    x => x.scoped_backend_probes['atto-source.llvm'].receipt.merged_tree = '0'.repeat(40),
    x => x.scoped_backend_probes['atto-source.llvm'].receipt.tests = [],
  ]) {
    const changed = structuredClone(contract);
    mutate(changed);
    assert.throws(() => validateScoped(changed, assert.ok));
  }
});
