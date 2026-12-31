// Independent finite mixed-width layout oracle, not compiler/guest evidence.
import test from 'node:test';
import assert from 'node:assert/strict';

const widths = Array.from({length: 11}, (_, i) => 2 ** i);
const align = (x, a) => Math.ceil(x / a) * a;
const validWidth = n => Number.isInteger(n) && n >= 1 && n <= 1024 && (n & (n - 1)) === 0;

function plan(sizes, len, kind, width = 1) {
    if (kind === 'aosoa' && !validWidth(width)) throw new RangeError('invalid block width');
    let end = 0;
    const starts = sizes.map(size => {
        const start = align(end, size);
        end = start + size * (kind === 'soa' ? len : kind === 'aosoa' ? width : 1);
        return start;
    });
    const stride = align(end, Math.max(...sizes));
    const bytes = kind === 'soa' ? end :
        stride * (kind === 'aos' ? len : Math.ceil(len / width));
    const offset = (i, f) => {
        if (!Number.isInteger(i) || i < 0 || i >= len ||
            !Number.isInteger(f) || f < 0 || f >= sizes.length) throw new RangeError('invalid cell');
        return starts[f] + (kind === 'aos' ? i * stride :
            kind === 'soa' ? i * sizes[f] :
            Math.floor(i / width) * stride + (i % width) * sizes[f]);
    };
    return {bytes, offset};
}

test('all u16 block widths agree with the explicit eleven-value ABI set', () => {
    const expected = new Set(widths);
    for (let n = 0; n <= 65535; n++) assert.equal(validWidth(n), expected.has(n));
    for (const n of [-1, 1.5, Infinity, NaN, 65536]) assert.equal(validWidth(n), false);
});

test('mixed-width layouts refine independent logical rows with byte-level writes', () => {
    let plans = 0, cells = 0, tails = 0;
    for (const a of [1, 2, 4, 8]) for (const b of [1, 2, 4, 8])
    for (const c of [1, 2, 4, 8]) {
        const sizes = [a, b, c];
        for (const len of [0, 1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 32, 33]) {
            const rows = Array.from({length: len}, (_, i) => sizes.map((_, f) => i * 3 + f));
            for (const [kind, width] of [['aos', 1], ['soa', 1], ...widths.map(w => ['aosoa', w])]) {
                const {bytes, offset} = plan(sizes, len, kind, width);
                const storage = new Uint8Array(bytes).fill(0xA5);
                const live = new Uint8Array(bytes);
                const write = (i, f, value) => {
                    let v = BigInt(value);
                    for (let b = 0; b < sizes[f]; b++) {
                        storage[offset(i, f) + b] = Number(v & 255n);
                        v >>= 8n;
                    }
                    assert.equal(v, 0n);
                };
                const read = (i, f) => {
                    let v = 0n;
                    for (let b = sizes[f] - 1; b >= 0; b--) {
                        v = (v << 8n) | BigInt(storage[offset(i, f) + b]);
                    }
                    return Number(v);
                };
                for (let i = 0; i < len; i++) for (let f = 0; f < 3; f++) {
                    const start = offset(i, f);
                    assert.equal(start % sizes[f], 0);
                    assert.ok(start >= 0 && start + sizes[f] <= bytes);
                    for (let b = start; b < start + sizes[f]; b++) {
                        assert.equal(live[b], 0, 'overlapping live bytes');
                        live[b] = 1;
                    }
                    write(i, f, rows[i][f]);
                    cells++;
                }
                for (let f = 0; f < 3; f++) for (let i = 0; i < len; i++) {
                    assert.equal(read(i, f), rows[i][f]);
                    write(i, f, read(i, f) + 17);
                }
                for (let i = 0; i < len; i++) for (let f = 0; f < 3; f++)
                    assert.equal(read(i, f), rows[i][f] + 17);
                for (let b = 0; b < bytes; b++) if (!live[b]) assert.equal(storage[b], 0xA5);
                assert.throws(() => offset(len, 0), RangeError);
                assert.throws(() => offset(-1, 0), RangeError);
                assert.throws(() => offset(0, 3), RangeError);
                if (kind === 'aosoa' && len % width !== 0) {
                    assert.throws(() => offset(Math.ceil(len / width) * width - 1, 0), RangeError);
                    tails++;
                }
                plans++;
            }
        }
    }
    assert.deepEqual({plans, cells, tails}, {plans: 12480, cells: 456768, tails: 8000});
});

test('independent known geometries prevent common-mode offset mistakes', () => {
    const sizes = [1, 8, 4];
    const row = plan(sizes, 5, 'aos');
    const col = plan(sizes, 5, 'soa');
    const tile = plan(sizes, 5, 'aosoa', 4);
    assert.deepEqual([row.bytes, row.offset(4, 0), row.offset(4, 1), row.offset(4, 2)], [120, 96, 104, 112]);
    assert.deepEqual([col.bytes, col.offset(4, 0), col.offset(4, 1), col.offset(4, 2)], [68, 4, 40, 64]);
    assert.deepEqual([tile.bytes, tile.offset(4, 0), tile.offset(4, 1), tile.offset(4, 2)], [112, 56, 64, 96]);
    for (const w of [0, 3, 7, 1023, 1025])
        assert.throws(() => plan(sizes, 5, 'aosoa', w), RangeError);
});
