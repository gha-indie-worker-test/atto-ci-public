// Stable accounting domain only. Canonical decimal strings, never Number.
const MAX = 9223372036854775807n;
function bytes(value) {
  if (typeof value !== 'string' || value.length > 19 || !/^(0|[1-9][0-9]*)(?![\s\S])/.test(value)) {
    throw new RangeError('invalid cumulative byte count');
  }
  const n = BigInt(value);
  if (n > MAX) throw new RangeError('cumulative byte count exceeds i64');
  return n;
}
export function checkedLedgerDelta(a0, f0, a1, f1) {
  const [a, f, b, g] = [a0, f0, a1, f1].map(bytes);
  if (f > a || g > b || b < a || g < f) throw new RangeError('invalid ledger transition');
  const da = b - a, df = g - f;
  return Object.freeze({allocated: String(da), freed: String(df), net: String(da - df)});
}
