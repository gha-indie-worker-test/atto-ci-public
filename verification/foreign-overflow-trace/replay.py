#!/usr/bin/env python3
"""Replay native and wasm32 reference against independent integer oracle."""
import ctypes
import hashlib
import itertools
import pathlib
import random
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent
LO, HI = -(1 << 63), (1 << 63) - 1
EDGES = (LO, LO + 1, -42, -1, 0, 1, 42, HI - 1, HI)
NODE = r'''
const fs = require('node:fs');
const bytes = fs.readFileSync(process.argv[1]);
const imports = WebAssembly.Module.imports(new WebAssembly.Module(bytes));
if (imports.length) throw Error('unexpected imports');
const {run,get_trace,get_calls} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
let result=[];
for (const line of fs.readFileSync(0,'utf8').trim().split('\n')) {
  const [a,b,c,s] = line.split(',').map(BigInt);
  result.push(`${run(a,b,c,s)},${get_trace()},${get_calls()}`);
}
process.stdout.write(result.join('\n')+'\n');
'''

def cases():
    yield from ((*abc, -17) for abc in itertools.product(EDGES, repeat=3))
    rng = random.Random(0x78563412)
    for i in range(100_000):
        a, b, c, s = (rng.randrange(LO, HI + 1) for _ in range(4))
        yield (LO if i % 7 == 0 else a, LO if i % 11 == 0 else b, c, s)

def oracle(a, b, c, s):
    if abs(a) > HI:
        return s, 0x1, 1
    if abs(b) > HI:
        return s, 0x11, 2
    return max(abs(a), min(abs(b), c)), 0x1123, 4

def line(row):
    return ','.join(map(str, row)) + '\n'

def main():
    inputs = list(cases())
    expected = [oracle(*row) for row in inputs]
    expected_bytes = ''.join(map(line, expected)).encode()
    stdin = ''.join(map(line, inputs)).encode()
    digest = hashlib.sha256(expected_bytes).hexdigest()
    counts = {n: sum(row[2] == n for row in expected) for n in (1, 2, 4)}
    assert len(inputs) == 100729 and counts == {1: 14367, 2: 7864, 4: 78498}
    flags = ['clang', '-std=c11', '-Wall', '-Wextra', '-Werror']
    with tempfile.TemporaryDirectory() as d:
        for opt in ('0', '2'):
            native = pathlib.Path(d) / f'native_O{opt}.so'
            wasm = pathlib.Path(d) / f'wasm_O{opt}.wasm'
            subprocess.run(flags + ['-O'+opt, '-fPIC', '-shared', str(ROOT/'foreign_sequence.c'), '-o', str(native)], check=True)
            lib = ctypes.CDLL(str(native))
            lib.run.argtypes = [ctypes.c_int64] * 4
            lib.run.restype = ctypes.c_int64
            for get in (lib.get_trace, lib.get_calls):
                get.argtypes = []
                get.restype = ctypes.c_uint32
            actual = ''.join(line((lib.run(*row), lib.get_trace(), lib.get_calls())) for row in inputs).encode()
            if actual != expected_bytes:
                raise RuntimeError('native transcript differs from oracle')
            print(f'NATIVE O{opt} cases={len(inputs)} sha256={digest}')
            subprocess.run(flags + ['--target=wasm32', '-O'+opt, '-nostdlib', '-Wl,--no-entry', '-Wl,--export=run', '-Wl,--export=get_trace', '-Wl,--export=get_calls', str(ROOT/'foreign_sequence.c'), '-o', str(wasm)], check=True)
            actual = subprocess.run(['node', '-e', NODE, str(wasm)], input=stdin, capture_output=True, check=True).stdout
            if actual != expected_bytes:
                raise RuntimeError('wasm transcript differs from oracle')
            print(f'WASM O{opt} cases={len(inputs)} sha256={digest}')
    print(f'OUTCOMES success={counts[4]} first={counts[1]} second={counts[2]}')

if __name__ == '__main__':
    main()
