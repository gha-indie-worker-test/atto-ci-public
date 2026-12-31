import {createBoundedAdmissionGate} from './cbc-bounded-gate-v1.mjs';
import {createByteBudgetedAdapter} from './cbc-byte-budget-v1.mjs';

// Local reference: limits adapter-declared reservations, not physical memory.
// No caller-selected charge or access to the underlying adapter is exposed.
export function createComposedAdmissionGate(fetchEvidence, chargeFor, maxPending, maxBytes) {
  const budget = createByteBudgetedAdapter(fetchEvidence, chargeFor, maxBytes);
  const gate = createBoundedAdmissionGate(budget.fetch, maxPending);
  return Object.freeze({admit:gate.admit, consume:gate.consume, close:gate.close,
    snapshot:()=>{
      const count=gate.snapshot(), bytes=budget.snapshot();
      return Object.freeze({...count,...bytes,drained:count.closed && count.pending===0 && bytes.used===0n && bytes.active===0n});
    }});
}
