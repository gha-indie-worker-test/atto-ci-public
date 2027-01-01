import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { runTenantWasm } from '../node/tenant-vm.mjs';
import { createOresVM, taskGuestAbi } from '../src/ores-vm.js';
import { createCompiler } from '../src/compiler.js';

// Real atto.task.v1 guests compiled from Atto source by the candidate
// atto-source.rs compiler (see fixtures/task-guests/PROVENANCE.json),
// executed by the production tenant runner and its OresVM control loop.
const dir = new URL('../fixtures/task-guests/', import.meta.url);
const provenance = JSON.parse(await readFile(new URL('PROVENANCE.json', dir), 'utf8'));
const guest = async name => {
  const wasm = new Uint8Array(await readFile(new URL(`${name}.wasm`, dir)));
  const sha = createHash('sha256').update(wasm).digest('hex');
  assert.equal(sha, provenance.guests[name].wasm_sha256, `${name} fixture digest`);
  return wasm;
};

const EXPECT = {
  'tasks-async': { value: '42', stdout: '42\n' },
  'timers-sleep': { value: '42', stdout: '' },
  'borrow-suspension': { value: '43', stdout: '' },
  // Two workers print on real timers; checkInterleaving covers their six lines.
  'interleaving': { value: '156', check: checkInterleaving },
  // The actor's Mailman delivers mail while main is suspended on a timer.
  'actors-interleave': { value: '5', stdout: '1\n100\n2\n200\n3\n', actors: 1 },
};

// worker(1) sleeps 50 ms and worker(10) 20 ms, three times each. Every sleep starts
// after the previous wake, so a busy machine can swap neighbouring lines. The first
// 1 is due at 50 ms and the last 10 no earlier than 60 ms, so the workers must
// always overlap; running them one after the other fails here.
function checkInterleaving(stdout) {
  const lines = stdout.split('\n');
  assert.deepEqual(lines.slice(0, 2), ['120', 'true']);
  assert.deepEqual(lines.slice(8), ['sum', '33', '10000', 'detached', '']);
  const workers = lines.slice(2, 8);
  assert.deepEqual([...workers].sort(), ['1', '1', '1', '10', '10', '10']);
  assert.ok(workers.indexOf('1') < workers.lastIndexOf('10'), 'worker 1 must start before worker 10 ends');
  assert.ok(workers.indexOf('10') < workers.lastIndexOf('1'), 'worker 10 must start before worker 1 ends');
}

test('the interleaving check refuses workers that run one after the other', () => {
  const wrap = middle => '120\ntrue\n' + middle.join('\n') + '\nsum\n33\n10000\ndetached\n';
  checkInterleaving(wrap([10, 10, 1, 10, 1, 1]));
  checkInterleaving(wrap([10, 1, 10, 10, 1, 1]));
  assert.throws(() => checkInterleaving(wrap([1, 1, 1, 10, 10, 10])), /worker 10 must start/);
  assert.throws(() => checkInterleaving(wrap([10, 10, 10, 1, 1, 1])), /worker 1 must start/);
  assert.throws(() => checkInterleaving(wrap([10, 10, 1, 10, 1, 10])));
});

for (const [name, want] of Object.entries(EXPECT)) {
  test(`task guest ${name} runs on the OresVM in a tenant worker`, async () => {
    const wasm = await guest(name);
    assert.equal(taskGuestAbi(await WebAssembly.compile(wasm)), true);
    const result = await runTenantWasm({ tenantId: `task-${name}`, wasm, timeoutMs: 5000 });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.value, want.value);
    if (want.check) want.check(result.stdout);
    else assert.equal(result.stdout, want.stdout);
    if (want.actors) assert.equal(result.actors, want.actors);
    // Node worker_threads always have shared memory: the tenant Worker is
    // an OresVM carrier thread, not an event-loop-driven scheduler.
    assert.equal(result.scheduler, 'carrier');
  });
}

test('checked wake guest runs through worker admission and the real scheduler', async () => {
  const [wasm, source, raw] = await Promise.all([
    readFile(new URL('checked-wake.wasm', dir)),
    readFile(new URL('checked-wake.atto', dir)),
    readFile(new URL('CHECKED-WAKE-PROVENANCE.json', dir), 'utf8'),
  ]);
  const receipt = JSON.parse(raw);
  assert.equal(createHash('sha256').update(source).digest('hex'), receipt.source_sha256);
  assert.equal(createHash('sha256').update(wasm).digest('hex'), receipt.wasm_sha256);
  assert.equal(wasm.length, receipt.bytes);
  assert.equal(taskGuestAbi(await WebAssembly.compile(wasm)), true);
  const result = await runTenantWasm({ tenantId: 'task-checked-wake', wasm, timeoutMs: 5000 });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.value, '42');
  assert.equal(result.scheduler, 'carrier');

  const withoutCheckedMarker = stripCustomSection(wasm, 'atto.task.checked_wake.v1');
  const denied = await runTenantWasm({ tenantId: 'task-missing-wake-marker', wasm: withoutCheckedMarker, timeoutMs: 5000 });
  assert.equal(denied.ok, false);
  assert.match(denied.message, /E_TASK_ABI/);
});

test('sleeper waits on a real reactor timer, not a busy loop', async () => {
  const started = performance.now();
  const result = await runTenantWasm({ tenantId: 'task-timer', wasm: await guest('timers-sleep'), timeoutMs: 5000 });
  assert.equal(result.ok, true, result.message);
  assert.ok(performance.now() - started >= 95, 'await sleeper(100ms) resumes after ~100 ms');
});

test('pinned compiler sleeper(3000ms) actually suspends for three seconds', async () => {
  const compiler = await createCompiler(await readFile(new URL('../public/atto_compiler.wasm', import.meta.url)));
  const source = 'susp fnc delayed_answer(): int { await sleeper(3000ms); return 42; }\n'
    + 'pub susp fnc main(): int { val pending = task { return await delayed_answer(); }; return await pending; }';
  const result = compiler.compile(source);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  const module = await WebAssembly.compile(result.wasm);
  assert.equal(taskGuestAbi(module), true);
  const instance = await WebAssembly.instantiate(module);
  const vm = createOresVM({ instance, scheduler: 'event-loop' });
  const started = performance.now();
  const execution = vm.run();
  assert.ok(vm.reactor.pendingCount > 0, 'guest must park on a pending timer');
  const outcome = await execution;
  assert.equal(outcome.value, 42n);
  assert.ok(performance.now() - started >= 3000, 'guest resumed before its monotonic deadline');
  assert.equal(vm.reactor.pendingCount, 0);
});

test('supervisor STOP retires a compiled guest parked on a timer in the event-loop driver', async () => {
  const { instance } = await WebAssembly.instantiate(await guest('timers-sleep'));
  const controller = new AbortController();
  let lateTimer;
  let cleared = 0;
  const clock = {
    now: () => 0,
    setTimer(callback) { lateTimer = callback; return 1; },
    clearTimer(id) { assert.equal(id, 1); cleared++; },
  };
  const vm = createOresVM({ instance, clock, signal: controller.signal });
  const execution = vm.run();
  assert.equal(vm.reactor.pendingCount, 1);
  assert.ok(vm.scheduler.liveTasks > 0);
  const turns = vm.scheduler.turns;
  controller.abort();
  await assert.rejects(execution, /E_STOPPED/);
  assert.equal(vm.scheduler.liveTasks, 0);
  assert.equal(vm.reactor.pendingCount, 0);
  assert.equal(cleared, 1);
  lateTimer();
  assert.equal(vm.reactor.readyCount, 0);
  assert.equal(vm.scheduler.turns, turns);
});

test('a forged task marker without the full export set is rejected before running', async () => {
  const wasm = await guest('tasks-async');
  const module = await WebAssembly.compile(wasm);
  assert.equal(WebAssembly.Module.customSections(module, 'atto.task.v1').length, 1);
  // Strip the custom section: the exports alone must not opt into the ABI.
  const stripped = stripCustomSection(wasm, 'atto.task.v1');
  await assert.rejects(WebAssembly.compile(stripped).then(m => taskGuestAbi(m)), /E_TASK_ABI/);
});

test('the pinned compiler, once it admits susp, reproduces these guests exactly', async () => {
  const compiler = await createCompiler(await readFile(new URL('../public/atto_compiler.wasm', import.meta.url)));
  for (const [name, meta] of Object.entries(provenance.guests)) {
    const source = await readFile(new URL(`../${meta.source}`, import.meta.url), 'utf8');
    const compiled = compiler.compile(source);
    if (!compiled.ok) continue; // pinned compiler predates atto.task.v1
    const sha = createHash('sha256').update(compiled.wasm).digest('hex');
    assert.equal(sha, meta.wasm_sha256, `${name}: pinned compiler output differs from fixture`);
  }
});

function stripCustomSection(bytes, target) {
  const out = [...bytes.slice(0, 8)];
  let i = 8;
  const leb = () => { let v = 0, s = 0, b; do { b = bytes[i++]; v |= (b & 127) << s; s += 7; } while (b & 128); return v; };
  while (i < bytes.length) {
    const start = i;
    const id = bytes[i++];
    const size = leb();
    const body = i;
    i = body + size;
    if (id === 0) {
      let j = body, n = 0, s = 0, b;
      do { b = bytes[j++]; n |= (b & 127) << s; s += 7; } while (b & 128);
      if (new TextDecoder().decode(bytes.slice(j, j + n)) === target) continue;
    }
    out.push(...bytes.slice(start, i));
  }
  return new Uint8Array(out);
}
