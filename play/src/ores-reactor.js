/** OresReactor: the tenant's host-owned NIO readiness reactor (browser profile).
 *
 * The reactor owns every pending host operation of one tenant: timers today,
 * plus any registered readiness source (fetch, WebSocket, actor mail). It
 * never executes guest code. A completed operation only becomes a *readiness
 * event* that the OresVM control loop collects with poll() and turns into a
 * runnable task (Java OresScheduler: "Timer callbacks never execute guest
 * turns"). This keeps one-writer-per-tenant semantics on a single Worker.
 *
 * Clock is injectable: { now(), setTimer(fn, ms) -> id, clearTimer(id) }.
 * The virtual clock (createVirtualClock) makes timer order deterministic in
 * tests and lets a run with only sleeping tasks finish without wall waits.
 */

export const MAX_PENDING_OPS = 4096;
export const MAX_TIMER_MS = 60_000;

export function realClock() {
  return {
    virtual: false,
    now: () => (globalThis.performance?.now?.() ?? Date.now()),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: id => clearTimeout(id),
  };
}

/** Carrier clock: real monotonic time, but no host timers. The carrier fires
 *  due timers itself on every poll and parks until nextDeadline(). */
export function carrierClock() {
  return {
    virtual: false,
    polled: true,
    now: () => (globalThis.performance?.now?.() ?? Date.now()),
  };
}

/** Deterministic clock: time only moves when the control loop advances it. */
export function createVirtualClock() {
  let time = 0;
  return {
    virtual: true,
    polled: true,
    now: () => time,
    advanceTo(t) { if (t > time) time = t; },
    setTimer: () => 0,
    clearTimer: () => {},
  };
}

export function createReactor({ clock = realClock(), maxPending = MAX_PENDING_OPS } = {}) {
  let nextOp = 1;
  let closed = false;
  const pending = new Map(); // op id -> { kind, deadline, owner }
  const ready = [];          // completed readiness events, FIFO
  let wake = null;           // resolver for a loop parked in waitForEvent()
  let hostTimer = null;

  function signal() {
    const w = wake;
    wake = null;
    w?.();
  }

  function admit(kind, owner) {
    if (closed) throw new Error('E_REACTOR: reactor closed');
    if (pending.size >= maxPending) throw new Error(`E_REACTOR_LIMIT: at most ${maxPending} pending host operations`);
    const id = nextOp++;
    pending.set(id, { id, kind, owner, deadline: null });
    return id;
  }

  function clearHostTimer() {
    if (hostTimer === null) return;
    const { handle } = hostTimer;
    hostTimer = null;
    clock.clearTimer(handle);
  }

  // The Worker has one host alarm for its entire timer table. Each arm
  // has its own identity so a callback cleared by STOP or rearming is inert.
  function armHostTimer(op) {
    clearHostTimer();
    if (!op) return;
    const alarm = { op, handle: null };
    hostTimer = alarm;
    alarm.handle = clock.setTimer(() => {
      if (hostTimer !== alarm) return;
      hostTimer = null;
      fireDue(clock.now());
      armHostTimer(earliestTimer());
    }, Math.max(0, Math.ceil(op.deadline - clock.now())));
  }

  function removePending(id) {
    const op = pending.get(id);
    if (!op) return null;
    pending.delete(id);
    if (op === hostTimer?.op) armHostTimer(earliestTimer());
    return op;
  }

  /** Complete an operation exactly once; late or duplicate completions are ignored. */
  function complete(id, value = 0n, failure = null) {
    const op = removePending(id);
    if (!op) return false;
    ready.push({ op: id, kind: op.kind, owner: op.owner, value, failure });
    signal();
    return true;
  }

  /** One-shot timer: owner becomes runnable once `ms` milliseconds elapse. */
  function timer(ms, owner) {
    if (typeof ms === 'bigint') {
      if (ms < 0n || ms > BigInt(MAX_TIMER_MS)) throw new Error(`E_TIMER: sleep must be 0..${MAX_TIMER_MS} ms`);
      ms = Number(ms);
    }
    if (!Number.isInteger(ms) || ms < 0 || ms > MAX_TIMER_MS) throw new Error(`E_TIMER: sleep must be 0..${MAX_TIMER_MS} ms`);
    const id = admit('timer', owner);
    const op = pending.get(id);
    op.deadline = clock.now() + ms;
    // A zero-length sleep is a yield through the reactor: ready on the next
    // poll, behind work that is already ready, with no clamped wall timer.
    if (ms === 0) { complete(id, 0n); return id; }
    if (!clock.polled && (!hostTimer || op.deadline < hostTimer.op.deadline)) armHostTimer(op);
    return id;
  }

  /** Register an externally completed operation (fetch, socket, mailbox). */
  function register(kind, owner) {
    return admit(kind, owner);
  }

  function cancel(id) {
    return removePending(id) !== null;
  }

  /** Collect every readiness event; on a polled clock, fire due timers first. */
  function poll() {
    if (clock.polled) fireDue(clock.now());
    return ready.splice(0, ready.length);
  }

  function earliestTimer() {
    let earliest = null;
    for (const op of pending.values()) {
      if (op.deadline !== null && (!earliest || op.deadline < earliest.deadline)) earliest = op;
    }
    return earliest;
  }

  /** Earliest pending timer deadline (Infinity when none). */
  function nextDeadline() {
    return earliestTimer()?.deadline ?? Infinity;
  }

  function fireDue(now) {
    const due = [...pending.values()]
      .filter(op => op.deadline !== null && op.deadline <= now)
      .sort((a, b) => a.deadline - b.deadline || a.id - b.id);
    for (const op of due) complete(op.id, 0n);
  }

  /** Park the loop until some event is ready. A virtual clock jumps straight
   *  to the earliest deadline instead of waiting on wall time. */
  function waitForEvent() {
    if (closed || ready.length) return Promise.resolve();
    if (clock.virtual) {
      const earliest = nextDeadline();
      if (earliest !== Infinity) {
        clock.advanceTo(earliest);
        fireDue(earliest);
        return Promise.resolve();
      }
    }
    return new Promise(resolve => { wake = resolve; });
  }

  function close() {
    closed = true;
    clearHostTimer();
    pending.clear();
    ready.length = 0;
    signal();
  }

  return {
    timer, register, complete, cancel, poll, waitForEvent, close, nextDeadline,
    get pendingCount() { return pending.size; },
    get readyCount() { return ready.length; },
    hasTimers() { for (const op of pending.values()) if (op.kind === 'timer') return true; return false; },
    pendingOwners() { return [...pending.values()].map(op => ({ op: op.id, kind: op.kind, owner: op.owner })); },
    now: () => clock.now(),
  };
}
