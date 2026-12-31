import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerTask } from '../src/worker-task.js';
import { CONTROL_STOP_MESSAGE } from '../src/ores-carrier-channel.js';

class FakeWorker {
  static instances = [];
  constructor(url, options) {
    this.url = url;
    this.options = options;
    this.terminated = 0;
    FakeWorker.instances.push(this);
  }
  postMessage(payload) {
    this.payload = payload;
    if (payload?.throwOnSend) throw new Error('DataCloneError');
  }
  terminate() { this.terminated++; }
  reply(data) { this.onmessage?.({ data }); }
  fail() { this.onerror?.(); }
  failDecode() { this.onmessageerror?.(); }
}
function harness() {
  FakeWorker.instances = [];
  return { task: createWorkerTask({ WorkerImpl: FakeWorker }), workers: FakeWorker.instances };
}
test('worker success settles and releases resources exactly once', async () => {
  const { task, workers } = harness();
  const promise = task.request('./worker.js', { source: '42' }, 1000);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].options.type, 'module');
  workers[0].reply({ ok: true, value: 42 });
  assert.deepEqual(await promise, { ok: true, value: 42 });
  assert.equal(workers[0].terminated, 1);
  assert.equal(task.cancel(), false);
  workers[0].reply({ ok: false });
  assert.equal(workers[0].terminated, 1);
});
test('Stop rejects immediately and stale messages cannot affect the next run', async () => {
  const { task, workers } = harness();
  const first = task.request('./compiler-worker.js', { source: 'long job' }, 1000);
  const oldWorker = workers[0];
  const staleCallback = oldWorker.onmessage;
  assert.equal(task.cancel(), true);
  await assert.rejects(first, /Operation cancelled/);
  assert.equal(oldWorker.terminated, 1);
  const second = task.request('./compiler-worker.js', { source: 'new job' }, 1000);
  staleCallback({ data: { ok: true, value: -1 } });
  assert.equal(workers[1].terminated, 0);
  workers[1].reply({ ok: true, value: 42 });
  assert.deepEqual(await second, { ok: true, value: 42 });
  assert.equal(workers[1].terminated, 1);
});
test('a concurrent request is forbidden and does not replace the live worker', async () => {
  const { task, workers } = harness();
  const first = task.request('./worker.js', {}, 1000);
  assert.throws(() => task.request('./worker.js', {}, 1000), /already active/);
  assert.equal(workers.length, 1);
  task.cancel();
  await assert.rejects(first, /cancelled/);
});
test('worker execution and message decoding errors reject and terminate', async () => {
  for (const [event, expected] of [['fail', /failed to load/], ['failDecode', /decoded/]]) {
    const { task, workers } = harness();
    const promise = task.request('./worker.js', {}, 1000);
    workers[0][event]();
    await assert.rejects(promise, expected);
    assert.equal(workers[0].terminated, 1);
  }
});
test('invalid payload / structured clone failure rejects with cleanup', async () => {
  const { task, workers } = harness();
  await assert.rejects(task.request('./worker.js', { throwOnSend: true }, 1000), /DataCloneError/);
  assert.equal(workers[0].terminated, 1);
  assert.equal(task.cancel(), false);
});
test('deadline terminates the worker and rejects once', async () => {
  const { task, workers } = harness();
  await assert.rejects(task.request('./worker.js', {}, 5), /deadline exceeded/);
  assert.equal(workers[0].terminated, 1);
  assert.equal(task.cancel(), false);
});
test('deadline error names the phase that timed out', async () => {
  const { task } = harness();
  await assert.rejects(task.request('./worker.js', {}, 5, 'Compilation'), /^Error: Compilation deadline exceeded$/);
});

test('invalid deadline rejected before worker allocation', () => {
  const { task, workers } = harness();
  for (const value of [0, -1, NaN, Infinity, 0.5, 2147483648, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => task.request('./worker.js', {}, value), RangeError);
  }
  assert.equal(workers.length, 0);
});

test('termination failure on worker success rejects and permanently fences task reuse', async () => {
  FakeWorker.instances = [];
  class UnstoppableWorker extends FakeWorker {
    terminate() { this.terminated++; throw new Error('synthetic terminate failure'); }
  }
  const task = createWorkerTask({ WorkerImpl: UnstoppableWorker });
  const result = task.request('./worker.js', {}, 1000);
  const worker = FakeWorker.instances[0];
  worker.reply({ ok: true, value: 42 });
  await assert.rejects(result, error =>
    error.message.startsWith('E_WORKER_TERMINATION:') &&
    error.cause?.message === 'synthetic terminate failure');
  assert.equal(worker.terminated, 1);
  assert.throws(() => task.request('./worker.js', {}, 1000), /already active/,
    'unconfirmed termination must never admit a second Worker');
});

test('cancellation with failed termination settles with a fenced Worker error', async () => {
  FakeWorker.instances = [];
  class UnstoppableWorker extends FakeWorker {
    terminate() { this.terminated++; throw new Error('termination unavailable'); }
  }
  const task = createWorkerTask({ WorkerImpl: UnstoppableWorker });
  const result = task.request('./worker.js', {}, 1000);
  assert.equal(task.cancel(), true);
  await assert.rejects(result, /E_WORKER_TERMINATION: Worker termination unconfirmed/);
  assert.equal(FakeWorker.instances[0].terminated, 1);
  assert.throws(() => task.request('./worker.js', {}, 1000), /already active/);
});

test('failed deadline setup releases the worker without posting a request', async () => {
  FakeWorker.instances = [];
  let failSetup = true;
  const task = createWorkerTask({
    WorkerImpl: FakeWorker,
    setTimer: (cb, ms) => {
      if (failSetup) throw new Error('timer setup failed');
      return setTimeout(cb, ms);
    }
  });
  await assert.rejects(task.request('./worker.js', {}, 1000), /timer setup failed/);
  assert.equal(FakeWorker.instances[0].terminated, 1);
  assert.equal(FakeWorker.instances[0].payload, undefined);
  failSetup = false;
  const next = task.request('./worker.js', {}, 1000);
  FakeWorker.instances[1].reply({ok:true});
  assert.deepEqual(await next, {ok:true});
});

test('bounded lifecycle histories agree with first terminal event semantics', async () => {
  const events = ['reply', 'error', 'decode', 'deadline', 'cancel'];
  let histories = 0;
  async function check(sequence) {
    FakeWorker.instances = [];
    let deadline, clears = 0;
    const task = createWorkerTask({
      WorkerImpl: FakeWorker,
      setTimer: callback => { deadline = callback; return 1; },
      clearTimer: handle => { assert.equal(handle, 1); clears++; }
    });
    const result = task.request('./worker.js', {}, 1000).then(
      value => ({kind:'reply',value}),
      error => ({kind:'error',message:error.message})
    );
    const w = FakeWorker.instances[0];
    const callbacks = {
      reply: () => reply({data:42}),
      error: () => onerror(),
      decode: () => decode(),
      deadline: () => deadline(),
      cancel: () => task.cancel()
    };
    const reply = w.onmessage, onerror = w.onerror, decode = w.onmessageerror;
    for (const event of sequence) callbacks[event]();
    const actual = await result;
    const first = sequence[0];
    if (first === 'reply') assert.deepEqual(actual,{kind:'reply',value:42});
    else {
      assert.equal(actual.kind,'error');
      assert.match(actual.message,{
        error:/failed to load/,decode:/decoded/,deadline:/deadline exceeded/,cancel:/cancelled/
      }[first]);
    }
    assert.equal(w.terminated,1);
    assert.equal(clears,1);
    assert.equal(task.cancel(),false);
    const next = task.request('./worker.js', {}, 1000);
    reply({data:-1});
    assert.equal(FakeWorker.instances[1].terminated,0);
    FakeWorker.instances[1].reply(7);
    assert.equal(await next,7);
    histories++;
  }
  for (const a of events) for (const b of events)
    for (const c of events) for (const d of events) await check([a,b,c,d]);
  assert.equal(histories,625);
});

test('retirement fence is observable synchronously after each terminal event', async () => {
  for (const terminal of ['reply','fail','failDecode','deadline','cancel']) {
    FakeWorker.instances = [];
    let deadline;
    class Unconfirmed extends FakeWorker {
      terminate() { this.terminated++; throw new Error('unconfirmed'); }
    }
    const task = createWorkerTask({WorkerImpl: Unconfirmed,
      setTimer: cb => { deadline = cb; return 1; }, clearTimer() {}});
    assert.equal(task.isFenced(),false);
    const result = task.request('./worker.js', {}, 1000);
    const rejected = assert.rejects(result,/E_WORKER_TERMINATION/);
    const worker = FakeWorker.instances[0];
    const late = worker.onmessage;
    if (terminal === 'deadline') deadline();
    else if (terminal === 'cancel') task.cancel();
    else worker[terminal](42);
    assert.equal(task.isFenced(),true);
    await rejected;
    late({data:42});
    assert.equal(task.isFenced(),true);
    assert.equal(worker.terminated,1);
    assert.throws(()=>task.request('./worker.js', {}, 1000),/already active/);
  }
});

test('confirmed retirement does not fence subsequent requests',async () => {
  const {task,workers}=harness();
  const first=task.request('./worker.js',{},1000);
  task.cancel();
  await assert.rejects(first,/cancelled/);
  assert.equal(task.isFenced(),false);
  const next=task.request('./worker.js',{},1000);
  workers[1].reply(42);
  assert.equal(await next,42);
  assert.equal(task.isFenced(),false);
});

test('cooperative STOP keeps the worker fenced until retirement', async () => {
  const { task, workers } = harness();
  const first = task.request('./runner-worker.js', {}, 1000, 'Execution', { cooperativeStopMs: 1000 });
  const rejected = assert.rejects(first, /Operation cancelled/);
  const stopped = task.cancelAndWait();
  assert.equal(workers[0].payload, CONTROL_STOP_MESSAGE);
  assert.equal(workers[0].terminated, 0);
  assert.throws(() => task.request('./runner-worker.js', {}, 1000), /already active/);
  workers[0].reply({ ok: false, message: 'E_STOPPED: supervisor CONTROL stopped the tenant' });
  assert.equal(await stopped, true);
  await rejected;
  assert.equal(workers[0].terminated, 1);
  const next = task.request('./runner-worker.js', {}, 1000);
  workers[1].reply({ ok: true, value: 42 });
  assert.deepEqual(await next, { ok: true, value: 42 });
});

test('cooperative STOP hard-terminates a worker that does not yield', async () => {
  const { task, workers } = harness();
  const request = task.request('./runner-worker.js', {}, 1000, 'Execution', { cooperativeStopMs: 5 });
  const rejected = assert.rejects(request, /Operation cancelled/);
  const stopped = task.cancelAndWait();
  assert.equal(workers[0].terminated, 0);
  assert.equal(await stopped, true);
  await rejected;
  assert.equal(workers[0].terminated, 1);
});

test('initial deadline registration failure retires worker before posting work', async () => {
  FakeWorker.instances = [];
  const task = createWorkerTask({
    WorkerImpl: FakeWorker,
    setTimer() { throw new Error('synthetic deadline setup failure'); },
    clearTimer() { assert.fail('no deadline timer was registered'); }
  });
  await assert.rejects(task.request('./worker.js', {}, 1000), /deadline setup failure/);
  assert.equal(FakeWorker.instances[0].payload, undefined);
  assert.equal(FakeWorker.instances[0].terminated, 1);
  assert.equal(task.cancel(), false);
});

test('cooperative STOP timer registration failure still retires the worker', async () => {
  FakeWorker.instances = [];
  let registrations = 0;
  const cleared = [];
  const task = createWorkerTask({
    WorkerImpl: FakeWorker,
    setTimer() {
      if (++registrations === 2) throw new Error('synthetic STOP timer setup failure');
      return 7;
    },
    clearTimer(timer) { cleared.push(timer); }
  });
  const first = task.request('./runner-worker.js', {}, 1000, 'Execution', { cooperativeStopMs: 100 });
  const rejected = assert.rejects(first, /Operation cancelled/);
  const staleCallback = FakeWorker.instances[0].onmessage;
  assert.equal(await task.cancelAndWait(), true);
  await rejected;
  assert.deepEqual(cleared, [7]);
  assert.equal(FakeWorker.instances[0].terminated, 1);
  const second = task.request('./worker.js', {}, 1000);
  staleCallback({ data: 'stale' });
  assert.equal(FakeWorker.instances[1].terminated, 0);
  FakeWorker.instances[1].reply(42);
  assert.equal(await second, 42);
});

test('cooperative lifecycle refinement across 1296 histories and two retirement outcomes', async () => {
  const events = ['reply', 'error', 'decode', 'deadline', 'cancel', 'grace'];
  const errors = {error:/failed to load/,decode:/decoded/,deadline:/deadline exceeded/,cancel:/cancelled/};
  let histories = 0;
  for (const a of events) for (const b of events) for (const c of events) for (const d of events) {
    for (const uncertain of [false, true]) {
      FakeWorker.instances = [];
      class Worker extends FakeWorker {
        terminate() { super.terminate(); if (uncertain) throw new Error('retirement uncertain'); }
      }
      const timers = new Map(), cleared = [];
      let id = 0;
      const task = createWorkerTask({WorkerImpl:Worker,
        setTimer: cb => { timers.set(++id,cb); return id; },
        clearTimer: n => cleared.push(n)});
      const result = task.request('./worker.js', {}, 1000, 'Execution', {cooperativeStopMs:100}).then(
        value => ({kind:'reply',value}), error => ({kind:'error',message:error.message}));
      const w = FakeWorker.instances[0], reply = w.onmessage, error = w.onerror, decode = w.onmessageerror;
      const callbacks = {reply:()=>reply({data:42}),error,decode,
        deadline:()=>timers.get(1)(),cancel:()=>task.cancel(),grace:()=>timers.get(2)?.()};
      let phase = 'running', outcome = null;
      for (const event of [a,b,c,d,'deadline']) {
        if (phase === 'running' && event === 'cancel') phase = 'stopping';
        else if (phase === 'running' && event !== 'grace') {outcome=event;phase='done';}
        else if (phase === 'stopping' && event !== 'cancel') {outcome='cancel';phase='done';}
        callbacks[event]();
      }
      const actual = await result;
      if (uncertain) {
        assert.equal(actual.kind,'error');
        assert.match(actual.message,/E_WORKER_TERMINATION/);
        assert.equal(await task.cancelAndWait(),false);
        assert.throws(()=>task.request('./worker.js',{},1000),/already active/);
      } else {
        if (outcome === 'reply') assert.deepEqual(actual,{kind:'reply',value:42});
        else {assert.equal(actual.kind,'error');assert.match(actual.message,errors[outcome]);}
        assert.equal(task.cancel(),false);
        const oldGrace = timers.get(2);
        const next = task.request('./worker.js',{},1000);
        reply({data:-1}); error(); decode(); timers.get(1)(); oldGrace?.();
        assert.equal(FakeWorker.instances[1].terminated,0);
        FakeWorker.instances[1].reply(7);
        assert.equal(await next,7);
      }
      assert.equal(w.terminated,1);
      assert.equal(cleared.filter(n=>n===1).length,1);
      histories++;
    }
  }
  assert.equal(histories,2592);
});
