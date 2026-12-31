import {createRevocableAdmissionGate} from './cbc-revocable-gate-v1.mjs';

// Capacity bounds unsettled admissions, not bytes or adapter-internal work.
// Shutdown settles callers promptly; only actual completion refunds a slot.
export function createBoundedAdmissionGate(fetchVerifiedEvidence, maxPending) {
  if (typeof fetchVerifiedEvidence !== 'function') throw new TypeError('trusted adapter required');
  if (!Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 65536) throw new RangeError('invalid pending limit');
  const controller = new AbortController();
  const inner = createRevocableAdmissionGate(q => fetchVerifiedEvidence(q, controller.signal));
  const waiting = new Set();
  const deny = reason => Object.freeze({admitted:false, reason});
  let closed = false, pending = 0;
  function admit(request) {
    if (closed) return Promise.resolve(deny('gate-closed'));
    if (pending === maxPending) return Promise.resolve(deny('pending-capacity'));
    pending++;
    return new Promise(resolve => {
      const entry = {resolve};
      waiting.add(entry);
      const finish = decision => {
        pending--;
        waiting.delete(entry);
        const settle = entry.resolve;
        entry.resolve = null;
        if (settle) settle(closed ? deny('gate-closed') : decision);
      };
      inner.admit(request).then(finish, () => finish(deny('evidence-unavailable')));
    });
  }
  function close() {
    if (closed) return false;
    closed = true;
    inner.close();
    for (const entry of waiting) {
      const settle = entry.resolve;
      entry.resolve = null;
      settle(deny('gate-closed'));
    }
    waiting.clear();
    controller.abort();
    return true;
  }
  return Object.freeze({admit, close, consume:inner.consume,
    snapshot:() => Object.freeze({closed,pending,maxPending})});
}
