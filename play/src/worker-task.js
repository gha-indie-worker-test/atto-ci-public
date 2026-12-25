import { carrierProducer, CONTROL_STOP, CONTROL_STOP_MESSAGE } from './ores-carrier-channel.js';

/** Own one disposable worker at a time and settle every request on cancellation.
 *  When the payload carries an OresVM carrier channel, cancellation first
 *  posts supervisor CONTROL STOP (the carrier sees it before its next DATA
 *  turn, even while parked), then terminates the Worker as the hard fence. */
export function createWorkerTask({ WorkerImpl = globalThis.Worker, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let active = null, fenced = false;
  function request(url, payload, timeoutMs, label = 'Execution', { cooperativeStopMs = 0 } = {}) {
    if (active) throw new Error('A worker request is already active');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 0x7fffffff)
      throw new RangeError('Invalid worker deadline');
    if (!Number.isInteger(cooperativeStopMs) || cooperativeStopMs < 0 || cooperativeStopMs > 1000)
      throw new RangeError('Invalid cooperative STOP budget');
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = new WorkerImpl(url, { type: 'module' }); }
      catch (error) { reject(error); return; }
      let settled = false;
      let timer, fallbackTimer, stopping;
      let notifyRetired;
      const retired = new Promise(resolve => { notifyRetired = resolve; });
      const signalCarrier = () => {
        if (typeof SharedArrayBuffer === 'function' && payload?.channel instanceof SharedArrayBuffer)
          carrierProducer(payload.channel).control(CONTROL_STOP);
      };
      function finish(error, result) {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimer(timer);
        if (fallbackTimer !== undefined) clearTimer(fallbackTimer);
        if (error && !stopping) {
          try { signalCarrier(); } catch { /* terminate still fences */ }
        }
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        // A failed termination is NOT proof the previous guest stopped.
        // Keep the task fenced against reuse, but always settle the promise.
        let terminationFailure = null;
        try { worker.terminate(); }
        catch (cause) {
          terminationFailure = new Error('E_WORKER_TERMINATION: Worker termination unconfirmed');
          terminationFailure.cause = cause;
          fenced = true;
        }
        if (!terminationFailure && active?.worker === worker) active = null;
        notifyRetired(!terminationFailure);
        if (terminationFailure) reject(terminationFailure);
        else if (error) reject(error);
        else resolve(result);
      }
      function stop() {
        if (settled || stopping) return;
        const error = new Error('Operation cancelled');
        if (!cooperativeStopMs) { finish(error); return; }
        stopping = error;
        // The original request deadline remains a hard upper bound.
        try {
          fallbackTimer = setTimer(() => finish(error), cooperativeStopMs);
          if (settled) return;
          signalCarrier();
          worker.postMessage(CONTROL_STOP_MESSAGE);
        } catch { finish(error); }
      }
      active = { worker, cancel: stop, retired };
      worker.onmessage = event => finish(stopping ?? null, event.data);
      worker.onerror = () => finish(stopping ?? new Error('Worker failed to load or execute'));
      worker.onmessageerror = () => finish(stopping ?? new Error('Worker response could not be decoded'));
      try {
        timer = setTimer(() => finish(stopping ?? new Error(`${label} deadline exceeded`)), timeoutMs);
        if (!settled) worker.postMessage(payload);
      } catch (error) { finish(error); }
    });
  }
  function cancel() {
    if (!active) return false;
    active.cancel();
    return true;
  }
  function cancelAndWait() {
    const owner = active;
    owner?.cancel();
    return owner?.retired ?? Promise.resolve(true);
  }
  return { request, cancel, cancelAndWait, isFenced: () => fenced };
}
