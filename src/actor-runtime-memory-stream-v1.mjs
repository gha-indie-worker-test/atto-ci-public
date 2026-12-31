// One consumer per trusted process/actor incarnation. No implicit rebinding.
// The reference validator accepts arbitrary canonical decimal timestamps;
// this streaming consumer explicitly supports u64 monotonic nanosecond clocks.
import { validateActorRuntimeMemoryObservation } from './actor-runtime-memory-observation.mjs';
import { checkedLedgerDelta } from './actor-memory-ledger-delta-v1.mjs';
const MAX_CLOCK = '18446744073709551615';
const less = (a, b) => a.length < b.length || (a.length === b.length && a < b);

// Opt in only when the trusted producer guarantees one stable cumulative
// allocation ledger domain for the entire actor incarnation.
export function createActorMemoryStream(processIdentity, actorIdentity, {stableAllocationLedger = false} = {}) {
  if (typeof stableAllocationLedger !== "boolean") throw new TypeError("invalid ledger policy");
  // Capture trusted identity values, not the caller's mutable object references.
  const process = Object.freeze({
    processId: processIdentity.processId,
    processGeneration: processIdentity.processGeneration
  });
  const actor = Object.freeze({
    actorId: actorIdentity.actorId,
    actorGeneration: actorIdentity.actorGeneration
  });
  let admitting = false;
  let latest = null;
  let ledgerHighWater = null;
  let ledgerTick = null;
  let latestLedgerDelta = null;
  return Object.freeze({
    admit(record) {
      if (admitting) throw new Error("reentrant telemetry admission");
      admitting = true;
      try {
        const candidate = validateActorRuntimeMemoryObservation(record, process, actor);
        const clock = candidate.sampledAtMonotonicNs;
        if (less(MAX_CLOCK, clock)) throw new RangeError('stream clock exceeds u64');
        if (latest !== null && !less(latest.sampledAtMonotonicNs, clock)) {
          throw new RangeError('replayed or out-of-order observation');
        }
        const allocated = candidate.metricValues.allocated_total_bytes;
        const freed = candidate.metricValues.freed_total_bytes;
        let delta = null;
        if (stableAllocationLedger && allocated !== null) {
          if (ledgerHighWater !== null && (less(allocated, ledgerHighWater.allocated) ||
              less(freed, ledgerHighWater.freed))) {
            throw new RangeError("cumulative allocation ledger regressed");
          }
          if (ledgerHighWater !== null) {
            delta = Object.freeze({
              ...checkedLedgerDelta(ledgerHighWater.allocated, ledgerHighWater.freed, allocated, freed),
              fromMonotonicNs: ledgerTick, toMonotonicNs: clock
            });
          }
          ledgerHighWater = Object.freeze({allocated, freed});
          ledgerTick = clock;
        }
        // Unsupported samples do not erase the previous supported high water.
        // Publish only after all validation succeeds; no mutation on denial.
        latestLedgerDelta = delta;
        latest = candidate;
        return candidate;
      } finally {
        admitting = false;
      }
    },
    get latest() { return latest; },
    get ledgerHighWater() { return ledgerHighWater; },
    // Null for first, unsupported or non-stable samples; a later supported
    // sample spans the gap since the last supported observation.
    get latestLedgerDelta() { return latestLedgerDelta; }
  });
}
