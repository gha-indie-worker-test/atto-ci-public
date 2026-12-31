const MAX = (1n << 63n) - 1n;
const valid = n => typeof n === 'bigint' && n > 0n && n <= MAX;

// Trusted adapter-declared reservation units; not physical heap measurements.
// A charge is held until the underlying operation settles, even after abort.
export function createByteBudgetedAdapter(fetchEvidence, chargeFor, limit) {
  if (typeof fetchEvidence !== 'function' || typeof chargeFor !== 'function') throw new TypeError('trusted functions required');
  if (!valid(limit)) throw new RangeError('invalid byte limit');
  let used = 0n, active = 0n;
  async function fetch(q, signal) {
    if (signal?.aborted) throw Error('aborted');
    const bytes = chargeFor(q);
    if (!valid(bytes)) throw new RangeError('invalid byte charge');
    if (signal?.aborted) throw Error('aborted');
    if (bytes > limit - used) throw Error('byte-capacity');
    used += bytes;
    active++;
    try { return await fetchEvidence(q, signal); }
    finally { used -= bytes; active--; }
  }
  return Object.freeze({fetch,snapshot:()=>Object.freeze({used,active,limit})});
}
