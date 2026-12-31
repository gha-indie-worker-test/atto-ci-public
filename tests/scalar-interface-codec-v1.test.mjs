// HOST_ONLY candidate: scalar C signature identity, not the complete .attoi format.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

const MAGIC = Buffer.from('ATTOABI1', 'ascii');
const DOMAIN = Buffer.from('atto.scalar-interface.host.v1\0', 'ascii');
const TYPES = ['void', 'i64', 'bool', 'f64'];
const TARGET = 'x86_64-linux-gnu';
const CONVENTION = 'c-default';
const fields = ['calling_convention', 'params', 'result', 'symbol', 'target'];
function requireShape(ok) { if (!ok) throw new Error('invalid scalar interface'); }
function encode(d) {
    requireShape(d && typeof d === 'object' && Object.keys(d).sort().join(',') === fields.join(','));
    requireShape(d.target === TARGET && d.calling_convention === CONVENTION);
    requireShape(typeof d.symbol === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(d.symbol));
    requireShape(Array.isArray(d.params) && d.params.length <= 2 && [...d.params].every(t => TYPES.indexOf(t) > 0));
    requireShape(TYPES.includes(d.result));
    const name = Buffer.from(d.symbol, 'ascii');
    return Buffer.concat([MAGIC, Buffer.from([1, 1, name.length]), name,
        Buffer.from([d.params.length, ...d.params.map(t => TYPES.indexOf(t)), TYPES.indexOf(d.result)])]);
}
function decode(bytes) {
    requireShape(Buffer.isBuffer(bytes) && bytes.length >= 14 && bytes.length <= 79);
    requireShape(bytes.subarray(0, 8).equals(MAGIC) && bytes[8] === 1 && bytes[9] === 1);
    const n = bytes[10], end = 11 + n;
    requireShape(n >= 1 && n <= 64 && end + 2 <= bytes.length);
    const rawName = bytes.subarray(11, end);
    requireShape(rawName.every(b => b < 128));
    const count = bytes[end];
    requireShape(count <= 2 && bytes.length === end + count + 2);
    const d = { target: TARGET, calling_convention: CONVENTION, symbol: rawName.toString('ascii'),
        params: Array.from(bytes.subarray(end + 1, end + 1 + count), b => TYPES[b]), result: TYPES[bytes[end + count + 1]] };
    requireShape(encode(d).equals(bytes));
    return d;
}
function identity(bytes) {
    decode(bytes); // only canonical, valid encodings may be fingerprinted
    return createHash('sha256').update(DOMAIN).update(bytes).digest('hex');
}
function descriptor(params, result, symbol = 'atto_scalar_probe') {
    return { target: TARGET, calling_convention: CONVENTION, symbol, params, result };
}
const signatures = [[], ...TYPES.slice(1).map(t => [t]),
    ...TYPES.slice(1).flatMap(a => TYPES.slice(1).map(b => [a, b]))]
    .flatMap(p => TYPES.map(r => descriptor(p, r)));

test('52 canonical signatures, 2704 pairwise identity checks', () => {
    const encoded = signatures.map(encode), hashes = encoded.map(identity);
    for (let i = 0; i < signatures.length; i++) {
        assert.deepEqual(decode(encoded[i]), signatures[i]);
        assert.deepEqual(encode(decode(encoded[i])), encoded[i]);
        for (let j = 0; j < signatures.length; j++) {
            assert.equal(encoded[i].equals(encoded[j]), i === j);
            assert.equal(hashes[i] === hashes[j], i === j);
        }
    }
    assert.equal(new Set(hashes).size, 52);
});

test('fixed byte vector and independent hash construction', () => {
    const d = descriptor(['i64', 'bool'], 'f64', 'f');
    const bytes = Buffer.from('4154544f414249310101016602010203', 'hex');
    assert.deepEqual(encode(d), bytes);
    assert.deepEqual(decode(bytes), d);
    assert.equal(identity(bytes), '577a7c9f5756166a5093d149875506485450d80e14fa539e8d386fd370343cb5');
    assert.equal(identity(bytes), createHash('sha256').update(Buffer.concat([DOMAIN, bytes])).digest('hex'));
});

test('every truncation and trailing byte rejects', () => {
    for (const d of signatures) {
        const bytes = encode(d);
        for (let n = 0; n < bytes.length; n++) assert.throws(() => decode(bytes.subarray(0, n)));
        for (let n = 0; n < 256; n++) assert.throws(() => decode(Buffer.concat([bytes, Buffer.from([n])])));
    }
});

test('unknown version, target, convention, type and malformed name reject', () => {
    const bytes = encode(descriptor(['i64', 'bool'], 'f64', 'f'));
    for (const [offset, value] of [[0,0], [7,50], [8,0], [8,2], [9,0], [9,2], [10,0], [10,65], [11,0], [11,255], [12,3], [13,0], [13,4], [14,255], [15,4]]) {
        const changed = Buffer.from(bytes); changed[offset] = value;
        assert.throws(() => decode(changed));
        assert.throws(() => identity(changed));
    }
    const d = descriptor([], 'void');
    for (const bad of [{ target: 'aarch64-linux-gnu' }, { calling_convention: 'ms-abi' }, { symbol: '' }, { symbol: 'é' }, { symbol: 'x'.repeat(65) }, { params: ['void'] }, { params: ['i64','bool','f64'] }, { params: Array(1) }, { result: 'ptr' }, { extra: true }]) {
        assert.throws(() => encode({...d, ...bad}));
    }
    const max = descriptor(['i64','f64'], 'bool', 'x'.repeat(64));
    assert.equal(encode(max).length, 79);
    assert.deepEqual(decode(encode(max)), max);
});

test('all legal name lengths, arities, and exact frame boundaries', () => {
    let roundtrips = 0, prefixes = 0, suffixes = 0, headers = 0;
    for (let n = 1; n <= 64; n++) {
        const symbol = 'x'.repeat(n);
        for (const shape of signatures) {
            const d = {...shape, symbol}, bytes = encode(d);
            assert.equal(bytes.length, 13 + n + d.params.length);
            assert.deepEqual(decode(bytes), d);
            roundtrips++;
            for (let size = 0; size < bytes.length; size++) {
                assert.throws(() => decode(bytes.subarray(0, size)));
                prefixes++;
            }
            assert.throws(() => decode(Buffer.concat([bytes, Buffer.from([0])])));
            suffixes++;
        }
        for (let k = 0; k <= 2; k++) {
            const bytes = encode(descriptor(Array(k).fill('i64'), 'bool', symbol));
            for (const offset of [10, 11 + n]) {
                for (let b = 0; b < 256; b++) {
                    if (b === bytes[offset]) continue;
                    const changed = Buffer.from(bytes);
                    changed[offset] = b;
                    assert.throws(() => decode(changed));
                    headers++;
                }
            }
        }
    }
    assert.deepEqual([roundtrips, prefixes, suffixes, headers], [3328, 156800, 3328, 97920]);
    console.log('SCALAR_FRAME_BOUNDARIES_PASS roundtrips=3328 prefixes=156800 suffixes=3328 headers=97920');
});

test('all byte values at every name position agree with the independent ASCII oracle', () => {
    const bytes = encode(descriptor(['i64', 'bool'], 'f64', 'x'.repeat(64)));
    let cases = 0, accepted = 0;
    for (let i = 0; i < 64; i++) {
        for (let b = 0; b < 256; b++) {
            const changed = Buffer.from(bytes);
            changed[11 + i] = b;
            const alpha = (b >= 65 && b <= 90) || (b >= 97 && b <= 122);
            const admitted = alpha || b === 95 || (i > 0 && b >= 48 && b <= 57);
            if (admitted) {
                const d = decode(changed);
                assert.equal(d.symbol.charCodeAt(i), b);
                assert.deepEqual(encode(d), changed);
                accepted++;
            } else {
                assert.throws(() => decode(changed));
            }
            cases++;
        }
    }
    assert.deepEqual([cases, accepted], [16384, 4022]);
    console.log('SCALAR_NAME_ALPHABET_PASS cases=16384 accepted=4022 rejected=12362');
});
