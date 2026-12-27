// Structural ELF sanity check and exact process-exit oracle. Not an AOT attestation.
import assert from 'node:assert/strict';

export function requireLinuxX64Elf(bytes) {
  assert.ok(Buffer.isBuffer(bytes) && bytes.length >= 64, 'short ELF64 header');
  assert.deepEqual([...bytes.subarray(0, 7)], [0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 'not little-endian ELF64');
  assert.ok([2, 3].includes(bytes.readUInt16LE(16)), 'not ELF executable or PIE');
  assert.equal(bytes.readUInt16LE(18), 62, 'not x86-64 ELF');
  assert.equal(bytes.readUInt32LE(20), 1, 'wrong ELF version');
  assert.notEqual(bytes.readBigUInt64LE(24), 0n, 'missing ELF entrypoint');
  assert.equal(bytes.readUInt16LE(52), 64, 'wrong ELF header size');
  const offset = bytes.readBigUInt64LE(32);
  const entrySize = bytes.readUInt16LE(54);
  const count = bytes.readUInt16LE(56);
  assert.ok(offset >= 64n && entrySize === 56 && count > 0 && count < 65535 &&
    offset + BigInt(entrySize * count) <= BigInt(bytes.length), 'invalid ELF program header table');
  let entryInExecutableLoad = false;
  const entry = bytes.readBigUInt64LE(24);
  for (let i = 0; i < count; i++) {
    const at = Number(offset) + i * entrySize;
    if (bytes.readUInt32LE(at) !== 1) continue; // PT_LOAD
    const fileOffset = bytes.readBigUInt64LE(at + 8);
    const address = bytes.readBigUInt64LE(at + 16);
    const fileSize = bytes.readBigUInt64LE(at + 32);
    const memSize = bytes.readBigUInt64LE(at + 40);
    assert.ok(fileSize <= memSize && fileOffset + fileSize <= BigInt(bytes.length), 'invalid ELF load bounds');
    if ((bytes.readUInt32LE(at + 4) & 1) && entry >= address && entry - address < fileSize)
      entryInExecutableLoad = true;
  }
  assert.ok(entryInExecutableLoad, 'entrypoint not in file-backed executable load segment');
}

export function expectedProcessExit(value) {
  assert.ok(typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value), 'not canonical nonnegative integer exit');
  const n = BigInt(value);
  assert.ok(n <= 255n, 'process exit cannot represent full i64; use a guest ABI oracle');
  return Number(n);
}
