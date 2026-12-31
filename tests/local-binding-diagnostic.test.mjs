import test from 'node:test';
import assert from 'node:assert/strict';
import { requirePrimaryDiagnostic } from '../bin/local-binding-diagnostic.mjs';

const source = '/tmp/fixture.atto';
const good = source + ': 2:3: E_CONST: invalid constant\n';
test('positioned primary diagnostic', () => requirePrimaryDiagnostic(good, source, 'E_CONST'));
test('Windows-style line ending', () => requirePrimaryDiagnostic(good.replace('\n', '\r\n'), source, 'E_CONST'));
for (const [name, stderr, expected = 'E_CONST'] of [
  ['quoted expected token', source + ': 2:3: E_TYPE: expected E_CONST\n'],
  ['substring', source + ': 2:3: E_CONST_OVERFLOW: overflow\n'],
  ['wrong file', '/tmp/other.atto: 2:3: E_CONST: invalid\n'],
  ['second diagnostic', good + good],
  ['extra crash text', good + 'panic\n'],
  ['missing position', source + ': E_CONST: invalid\n'],
  ['zero line', source + ': 0:3: E_CONST: invalid\n'],
  ['missing message', source + ': 2:3: E_CONST: \n'],
  ['control byte', source + ': 2:3: E_CONST: invalid\0\n'],
  ['parser fallback', source + ': 2:3: E_SYNTAX: invalid\n', 'E_SYNTAX'],
]) test('rejects ' + name, () => assert.throws(() => requirePrimaryDiagnostic(stderr, source, expected)));
