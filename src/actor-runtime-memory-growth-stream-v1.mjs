// HOST_ONLY reference adapter; not a production runtime or a leak-freedom proof.
// One instance per registry-authenticated process/actor incarnation, stable
// private-heap accounting domain and homogeneous workload policy.
// completedWork and quiescent must come from the trusted producer in the same
// coherent observation. Decode wire JSON before admitting it. Equal counts
// alone do not establish equivalent workload mixes.
import { createActorMemoryStream } from './actor-runtime-memory-stream-v1.mjs';
const I64 = 9223372036854775807n, U64 = 18446744073709551615n;
function count(value) {
  if (typeof value !== 'string' || value.length > 19 || !/^(0|[1-9][0-9]*)(?![\s\S])/.test(value)) throw new RangeError('invalid completed-work count');
  const n = BigInt(value);
  if (n > I64) throw new RangeError('completed-work count overflow');
  return n;
}
export function createActorMemoryGrowthStream(processIdentity, actorIdentity, {stride, minimumBytes, windows}) {
  const step = count(stride), minimum = count(minimumBytes);
  if (step === 0n || minimum === 0n || !Number.isSafeInteger(windows) || windows < 1) throw new RangeError('invalid growth policy');
  const stream = createActorMemoryStream(processIdentity, actorIdentity);
  let active = false, lastWork = null, baseline = null, streak = 0, status = 'unknown';
  return Object.freeze({
    observe(record, completedWork, quiescent) {
      if (active) throw new Error('reentrant growth admission');
      active = true;
      try {
        const work = count(completedWork);
        if (typeof quiescent !== 'boolean' || (lastWork !== null && work < lastWork)) throw new RangeError('invalid or regressed checkpoint');
        // Rejected records are stutters: do not erase a warning or advance work.
        const sample = stream.admit(record);
        const bytes = sample.metricValues.private_heap_used_bytes;
        lastWork = work;
        if (!quiescent || bytes === null || work === I64 || BigInt(sample.sampledAtMonotonicNs) === U64) {
          baseline = null; streak = 0; status = 'unknown'; return status;
        }
        const b = BigInt(bytes), previous = baseline;
        baseline = {work, bytes:b};
        if (previous === null) {streak = 0; status = 'baseline';}
        else if (work - previous.work !== step) {streak = 0; status = 'unknown';}
        else {
          if (b - previous.bytes >= minimum) {if (streak < windows) streak++;}
          else streak = 0;
          status = streak === windows ? 'suspected_retention' : 'no_sustained_growth';
        }
        return status;
      } finally {active = false;}
    },
    get status() {return status;},
    get latest() {return stream.latest;}
  });
}
