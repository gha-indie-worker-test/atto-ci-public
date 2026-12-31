// Shared source-free oracle and Atto source candidates. No compiler is executed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const MIN = -(1n << 63n);
const MAX = (1n << 63n) - 1n;
const within = x => MIN <= x && x <= MAX;
const cases = [];
let wrapMutants = 0;
let logicalMutants = 0;
for (let k = 0n; k <= 62n; k++) {
  const multiplier = 1n << k;
  const lower = MIN / multiplier;
  const upper = MAX / multiplier;
  const operands = [...new Set([
    MIN, MAX, -1n, 0n, 1n,
    lower - 1n, lower, lower + 1n,
    upper - 1n, upper, upper + 1n,
  ].filter(within))].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  for (const x of operands) {
    // Independent exact product oracle versus candidate target lowering.
    const product = x * multiplier;
    const admit = within(product);
    const shifted = BigInt.asIntN(64, x << k);
    const roundtrip = (shifted >> k) === x;
    assert.equal(roundtrip, admit, `admission at ${x}, ${k}`);
    if (admit) assert.equal(shifted, product, `value at ${x}, ${k}`);
    if (!admit) wrapMutants++;
    const logical = (BigInt.asUintN(64, shifted) >> k) === BigInt.asUintN(64, x);
    if (logical !== admit) logicalMutants++;
    const source = `fnc multiply(int x): int { return x * ${multiplier}; }\npub fnc main(): int { return multiply(${x}); }\n`;
    cases.push({
      id: `pow2-${k}-${x < 0n ? 'n' + (-x) : 'p' + x}`,
      source,
      sourceSha256: createHash('sha256').update(source).digest('hex'),
      expected: admit ? { kind: 'value', i64: product.toString() } : { kind: 'integer-overflow' },
    });
  }
}
assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
assert.equal(new Set(cases.map(c => c.sourceSha256)).size, cases.length);
assert.ok(wrapMutants > 0 && logicalMutants > 0, 'mutation controls must distinguish defective lowering');
const valueCount = cases.filter(c => c.expected.kind === 'value').length;
const result = { schema: 'atto.checked-i64-power-of-two.candidate.v1',
  evidence: 'HOST_REFERENCE_ONLY', compilerExecuted: false, backendParityCertified: false,
  backendEvidence: Object.fromEntries(['java', 'rs', 'llvm', 'net', 'cranelift', 'wasm', 'js', 'forge', 'wasmtime'].map(b => [b, 'NOT_EXECUTED'])),
  notes: 'Overflow cases require classified compile rejection with no artifact or a runtime integer-overflow fault, never a returned value. No exact diagnostic code is standardized here.',
  cases };
if (process.argv.includes('--emit')) console.log(JSON.stringify(result, null, 2));
else console.log(JSON.stringify({ cases: cases.length, values: valueCount, overflow: cases.length - valueCount, wrapMutants, logicalMutants, compilerExecuted: false }));
