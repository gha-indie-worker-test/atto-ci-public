// Compile dynamic Atto expressions, then execute the resulting ES module.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const {compileAttoScalarV1} = await import(pathToFileURL(resolve(process.argv[2], 'src/program-v2.mjs')));
const expressions = new Map([[2,'a+b'], [3,'a-b'], [5,'a*b'], [7,'a/b'], [9,'Integer.rem(a,b)']]);
const source = Array.from(expressions, ([mode, expr]) =>
    `pub fnc op_${mode}(int a,int b): int { return ${expr}; }\n`).join('');
const esm = compileAttoScalarV1(source);
const guest = await import('data:text/javascript;base64,' + Buffer.from(esm).toString('base64'));
const signed = (lo, hi) => BigInt.asIntN(64, (BigInt(hi) << 32n) | BigInt(lo));
const counts = [0, 0, 0];
const seen = new Set();
for (const [a,b,c,d,mode,status,lo,hi] of JSON.parse(readFileSync(0,'utf8'))) {
    if (!expressions.has(mode)) continue;
    const invoke = () => guest['op_' + mode](signed(a,b), signed(c,d));
    if (status === 0) assert.equal(invoke(), signed(lo,hi));
    else {
        assert.ok(status === 1 || status === 2);
        const code = status === 1 ? 'ORES_I64_OVERFLOW:' : 'ORES_I64_DIVISION_BY_ZERO:';
        assert.throws(invoke, e => e instanceof RangeError && e.message.startsWith(code));
    }
    seen.add(mode);
    counts[status]++;
}
assert.equal(seen.size, expressions.size);
assert.ok(counts.every(n => n > 0));
assert.equal(guest.op_5(6n, 7n), 42n);
console.log('Atto JS values, overflow, zero divisor', counts, 'ESM SHA256',
            createHash('sha256').update(esm).digest('hex'));
