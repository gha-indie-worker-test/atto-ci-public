import {createAdmissionGate} from './cbc-admission-v1.mjs';

// Process-local, one-way policy revocation. No cancellation of the trusted
// adapter, distributed revocation, or rollback of already consumed authority.
export function createRevocableAdmissionGate(fetchVerifiedEvidence) {
  const inner = createAdmissionGate(fetchVerifiedEvidence);
  let closed = false;
  const denied = () => Object.freeze({admitted:false, reason:'gate-closed'});
  async function admit(request) {
    if (closed) return denied();
    const decision = await inner(request);
    return closed ? denied() : decision;
  }
  function consume(decision, request) {
    return !closed && inner.consume(decision, request);
  }
  function close() {
    if (closed) return false;
    closed = true;
    return true;
  }
  return Object.freeze({admit, consume, close});
}
