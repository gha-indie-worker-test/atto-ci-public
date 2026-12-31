import assert from 'node:assert/strict';

// Rust attoc single-source CLI: `${path}: ${line}:${col}: ${code}: ${message}`.
// Other diagnostic formats require an explicitly reviewed adapter.
export function requirePrimaryDiagnostic(stderr, source, expected) {
  assert.equal(typeof stderr, 'string');
  assert.equal(typeof source, 'string');
  assert.ok(source.length > 0 && !/[\r\n\0]/.test(source), 'invalid source identity');
  assert.match(expected, /^E_[A-Z0-9_]+$/);
  const prefix = source + ': ';
  const line = stderr.replace(/\r?\n$/, '');
  assert.ok(line.startsWith(prefix), 'diagnostic source mismatch');
  const match = /^([1-9][0-9]*):([1-9][0-9]*): (E_[A-Z0-9_]+): ([^\r\n\0]+)$/.exec(line.slice(prefix.length));
  assert.ok(match, 'expected one positioned compiler diagnostic');
  assert.equal(match[3], expected, 'wrong primary diagnostic');
  assert.ok(!['E_SYNTAX', 'E_UNKNOWN_TYPE', 'E_UNSUPPORTED', 'E_UNSUPPORTED_TYPE'].includes(match[3]),
    'parser or unsupported fallback is not semantic evidence');
}
